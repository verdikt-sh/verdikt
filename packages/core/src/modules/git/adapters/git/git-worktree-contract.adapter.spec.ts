import { spawnSync } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CliGitAdapter } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import {
  FAKE_GIT,
  FakeGitAdapter,
} from "@repo/core/modules/git/adapters/git/fake-git.adapter";
import type {
  GitPort,
  GitRepositoryInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

const COMMIT = expect.stringMatching(/^[0-9a-f]{40}$/u);

type Change = "modified" | "untracked";

interface World {
  port: GitPort;
  repository: () => Promise<GitRepositoryInput>;
  place: (name: string) => string;
  dropFolder: (path: string) => Promise<void>;
  change: (path: string, change: Change) => Promise<void>;
  close: () => Promise<void>;
}

const SETUP_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: process.env.HOME ?? tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trim();
}

async function onDisk(): Promise<World> {
  const top = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-git-worktree-")),
  );
  const bed = await bootRealProcessService();
  const port = new CliGitAdapter({
    processes: bed.service,
    shell: {
      whenUsable: () => Promise.resolve(),
      agentEnvironment: (extra) => ({
        PATH: SETUP_ENV.PATH,
        HOME: top,
        ...extra,
      }),
    },
    logger: new FakeLoggerAdapter(),
    needsDeveloperTools: false,
  });
  const executable = (await port.locate(SETUP_ENV.PATH)) ?? "git";
  return {
    port,
    repository: async () => {
      const root = join(top, "repo");
      git(top, "init", "--quiet", "--initial-branch=main", root);
      await writeFile(join(root, "file.txt"), "content\n");
      git(root, "add", "file.txt");
      git(root, "commit", "--quiet", "-m", "first");
      return { git: executable, root };
    },
    place: (name) => join(top, "worktrees", name),
    dropFolder: (path) => rm(path, { recursive: true, force: true }),
    change: async (path, change) => {
      const file = change === "modified" ? "file.txt" : "new.txt";
      await writeFile(join(path, file), "changed by hand, longer\n");
    },
    close: async () => {
      await bed.close();
      await rm(top, { recursive: true, force: true });
    },
  };
}

function inMemory(): Promise<World> {
  const port = new FakeGitAdapter();
  return Promise.resolve({
    port,
    repository: () => {
      port.addRepository({ root: "/fake/repo" });
      return Promise.resolve({ git: FAKE_GIT, root: "/fake/repo" });
    },
    place: (name) => `/fake/worktrees/${name}`,
    dropFolder: (path) => {
      port.dropFolder(path);
      return Promise.resolve();
    },
    change: (path, change) => {
      port.dirty(
        path,
        change === "modified"
          ? { path: "file.txt", status: "modified", added: 1, removed: 1 }
          : { path: "new.txt", status: "untracked", added: 1, removed: 0 },
      );
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "CliGitAdapter", create: onDisk },
  { name: "FakeGitAdapter", create: inMemory },
])("$name keeps the worktree side of the git port's contract", ({ create }) => {
  let world: World;
  let repository: GitRepositoryInput;

  afterEach(async () => {
    await world.close();
  });

  async function added(name: string): Promise<string> {
    const path = world.place(name);
    const failure = await world.port.addWorktree({
      ...repository,
      path,
      branch: `ada/${name}`,
      base: "main",
      lockReason: `verdikt:${name}`,
      create: true,
      force: false,
    });
    expect(failure).toBeNull();
    return path;
  }

  async function begin(): Promise<void> {
    world = await create();
    repository = await world.repository();
  }

  it("lists the main worktree first, then each linked one by path, with its branch and lock", async () => {
    await begin();
    const held = await added("held");
    const open = await added("open");
    await world.port.unlockWorktree({ ...repository, path: open });

    await expect(world.port.worktrees(repository)).resolves.toEqual([
      {
        path: repository.root,
        branch: "main",
        head: COMMIT,
        main: true,
        locked: null,
        prunable: false,
      },
      {
        path: held,
        branch: "ada/held",
        head: COMMIT,
        main: false,
        locked: "verdikt:held",
        prunable: false,
      },
      {
        path: open,
        branch: "ada/open",
        head: COMMIT,
        main: false,
        locked: null,
        prunable: false,
      },
    ]);
  });

  it("lists the same worktrees from a linked one as from the main one", async () => {
    await begin();
    const linked = await added("linked");

    await expect(
      world.port.worktrees({ ...repository, root: linked }),
    ).resolves.toEqual(await world.port.worktrees(repository));
  });

  it("says an unlocked entry whose folder is gone is prunable, and never a locked one", async () => {
    await begin();
    const held = await added("held");
    const open = await added("open");
    await world.port.unlockWorktree({ ...repository, path: open });
    await world.dropFolder(held);
    await world.dropFolder(open);

    const entries = await world.port.worktrees(repository);

    expect(entries?.slice(1)).toMatchObject([
      { path: held, locked: "verdikt:held", prunable: false },
      { path: open, locked: null, prunable: true },
    ]);
  });

  it("locks and unlocks once, and says no to a second time or to a path git does not hold", async () => {
    await begin();
    const path = await added("twice");
    const nowhere = world.place("nowhere");

    await expect(
      world.port.lockWorktree({ ...repository, path, reason: "again" }),
    ).resolves.toBe(false);
    await expect(
      world.port.unlockWorktree({ ...repository, path }),
    ).resolves.toBe(true);
    await expect(
      world.port.unlockWorktree({ ...repository, path }),
    ).resolves.toBe(false);
    await expect(
      world.port.lockWorktree({ ...repository, path, reason: "mine" }),
    ).resolves.toBe(true);
    await expect(
      world.port.lockWorktree({ ...repository, path: nowhere, reason: "x" }),
    ).resolves.toBe(false);
    await expect(
      world.port.unlockWorktree({ ...repository, path: nowhere }),
    ).resolves.toBe(false);
    const entries = await world.port.worktrees(repository);
    expect(entries?.[1]?.locked).toBe("mine");
  });

  it("adds a detached worktree at a commit, with no branch, and removes it forced", async () => {
    await begin();
    const path = world.place("throwaway");

    await expect(
      world.port.addDetachedWorktree({ ...repository, path, commit: "HEAD" }),
    ).resolves.toBe(true);
    const entries = await world.port.worktrees(repository);
    expect(entries?.[1]).toMatchObject({ path, branch: null, locked: null });

    await expect(
      world.port.removeWorktree({ ...repository, path, force: true }),
    ).resolves.toBe("removed");
    const left = await world.port.worktrees(repository);
    expect(left?.map((entry) => entry.path)).toEqual([repository.root]);
  });

  it("adds a detached worktree from a linked worktree, into its repository", async () => {
    await begin();
    const linked = await added("task");
    const path = world.place("lane");

    await expect(
      world.port.addDetachedWorktree({
        ...repository,
        root: linked,
        path,
        commit: "HEAD",
      }),
    ).resolves.toBe(true);
    const entries = await world.port.worktrees(repository);
    expect(entries?.map((entry) => entry.path)).toContain(path);
  });

  it("removes a clean unlocked worktree, and forgets it", async () => {
    await begin();
    const path = await added("clean");
    await world.port.unlockWorktree({ ...repository, path });

    await expect(
      world.port.removeWorktree({ ...repository, path, force: false }),
    ).resolves.toBe("removed");

    const entries = await world.port.worktrees(repository);
    expect(entries?.map((entry) => entry.path)).toEqual([repository.root]);
  });

  it.each<Change>(["modified", "untracked"])(
    "refuses a worktree with a %s file unless forced",
    async (change) => {
      await begin();
      const path = await added(change);
      await world.port.unlockWorktree({ ...repository, path });
      await world.change(path, change);

      await expect(
        world.port.removeWorktree({ ...repository, path, force: false }),
      ).resolves.toBe("dirty");
      await expect(
        world.port.removeWorktree({ ...repository, path, force: true }),
      ).resolves.toBe("removed");
    },
  );

  it("refuses a locked worktree, even forced once", async () => {
    await begin();
    const path = await added("locked");

    await expect(
      world.port.removeWorktree({ ...repository, path, force: false }),
    ).resolves.toBe("locked");
    await expect(
      world.port.removeWorktree({ ...repository, path, force: true }),
    ).resolves.toBe("locked");
  });

  it("removes a locked worktree with changes when forced even locked, as git does with --force twice", async () => {
    await begin();
    const path = await added("locked");
    await world.change(path, "untracked");

    await expect(
      world.port.removeWorktree({ ...repository, path, force: "even-locked" }),
    ).resolves.toBe("removed");

    const entries = await world.port.worktrees(repository);
    expect(entries?.map((entry) => entry.path)).toEqual([repository.root]);
  });

  it("removes the entry of a worktree whose folder is gone", async () => {
    await begin();
    const path = await added("gone");
    await world.port.unlockWorktree({ ...repository, path });
    await world.dropFolder(path);

    await expect(
      world.port.removeWorktree({ ...repository, path, force: false }),
    ).resolves.toBe("removed");
  });

  it("lists nothing uncommitted in a clean worktree", async () => {
    await begin();
    const path = await added("clean");

    await expect(
      world.port.uncommitted({ git: repository.git, worktree: path }),
    ).resolves.toEqual({ kind: "listed", files: [], total: 0 });
  });

  it("lists a modified file and an untracked one with the lines they change", async () => {
    await begin();
    const path = await added("dirty");
    await world.change(path, "modified");
    await world.change(path, "untracked");

    const found = await world.port.uncommitted({
      git: repository.git,
      worktree: path,
    });

    expect(found).toEqual({
      kind: "listed",
      files: expect.arrayContaining([
        { path: "file.txt", status: "modified", added: 1, removed: 1 },
        { path: "new.txt", status: "untracked", added: 1, removed: 0 },
      ]) as unknown,
      total: 2,
    });
  });

  it("finds a branch locally, and nowhere once it is gone", async () => {
    await begin();

    await expect(
      world.port.branchPlace({ ...repository, branch: "main" }),
    ).resolves.toBe("local");
    await expect(
      world.port.branchPlace({ ...repository, branch: "ada/nowhere" }),
    ).resolves.toBeNull();
  });

  it("adds a worktree onto a branch that already exists, without creating it", async () => {
    await begin();
    const path = await added("kept");
    await world.port.unlockWorktree({ ...repository, path });
    await world.port.removeWorktree({ ...repository, path, force: false });

    await expect(
      world.port.addWorktree({
        ...repository,
        path,
        branch: "ada/kept",
        base: "ada/kept",
        lockReason: "verdikt:kept",
        create: false,
        force: false,
      }),
    ).resolves.toBeNull();

    const entries = await world.port.worktrees(repository);
    expect(entries?.[1]).toMatchObject({
      path,
      branch: "ada/kept",
      locked: "verdikt:kept",
    });
  });

  it("adds a worktree on a commit and no branch, locked, over a stale entry only when forced", async () => {
    await begin();
    const path = await added("detached");
    const commit = await world.port.head({ ...repository, root: path });
    await world.port.unlockWorktree({ ...repository, path });
    await world.dropFolder(path);
    const detached = {
      ...repository,
      path,
      branch: null,
      base: commit ?? "",
      lockReason: "verdikt:detached",
      create: false,
    };

    await expect(
      world.port.addWorktree({ ...detached, force: false }),
    ).resolves.toBe("unknown");
    await expect(
      world.port.addWorktree({ ...detached, force: true }),
    ).resolves.toBeNull();

    const entries = await world.port.worktrees(repository);
    expect(entries?.slice(1)).toEqual([
      {
        path,
        branch: null,
        head: commit,
        main: false,
        locked: "verdikt:detached",
        prunable: false,
      },
    ]);
  });

  it("says the base is missing when the commit of a worktree without a branch is gone", async () => {
    await begin();

    await expect(
      world.port.addWorktree({
        ...repository,
        path: world.place("gone"),
        branch: null,
        base: "f".repeat(40),
        lockReason: "verdikt:gone",
        create: false,
        force: false,
      }),
    ).resolves.toBe("base-missing");
  });

  it("adds over a stale entry only when forced", async () => {
    await begin();
    const path = await added("stale");
    await world.port.unlockWorktree({ ...repository, path });
    await world.dropFolder(path);
    const again = {
      ...repository,
      path,
      branch: "ada/stale",
      base: "ada/stale",
      lockReason: "verdikt:again",
      create: false,
    };

    await expect(
      world.port.addWorktree({ ...again, force: false }),
    ).resolves.toBe("branch-unavailable");
    await expect(
      world.port.addWorktree({ ...again, force: true }),
    ).resolves.toBeNull();

    const entries = await world.port.worktrees(repository);
    expect(entries?.slice(1)).toEqual([
      {
        path,
        branch: "ada/stale",
        head: COMMIT,
        main: false,
        locked: "verdikt:again",
        prunable: false,
      },
    ]);
  });

  it("says a path git does not hold is not registered, and fails on the main worktree", async () => {
    await begin();

    await expect(
      world.port.removeWorktree({
        ...repository,
        path: world.place("nowhere"),
        force: true,
      }),
    ).resolves.toBe("not-registered");
    await expect(
      world.port.removeWorktree({
        ...repository,
        path: repository.root,
        force: true,
      }),
    ).resolves.toBe("failed");
  });
});

describe("CliGitAdapter's worktrees on this device's git", () => {
  let world: World;

  afterEach(async () => {
    await world.close();
  });

  it("lists a detached worktree without a branch", async () => {
    world = await onDisk();
    const repository = await world.repository();
    const path = world.place("detached");
    git(repository.root, "worktree", "add", "--quiet", "--detach", path);

    const entries = await world.port.worktrees(repository);

    expect(entries?.[1]).toEqual({
      path,
      branch: null,
      head: COMMIT,
      main: false,
      locked: null,
      prunable: false,
    });
  });

  it("pays for its emptied filters: a filtered file whose date moved looks modified", async () => {
    world = await onDisk();
    const repository = await world.repository();
    const { root } = repository;
    git(root, "config", "filter.upper.clean", "tr a-z A-Z");
    git(root, "config", "filter.upper.smudge", "tr A-Z a-z");
    await writeFile(join(root, ".gitattributes"), "*.big filter=upper\n");
    await writeFile(join(root, "asset.big"), "stored upper\n");
    git(root, "add", ".gitattributes", "asset.big");
    git(root, "commit", "--quiet", "-m", "filtered");
    const path = world.place("filtered");
    await world.port.addWorktree({
      ...repository,
      path,
      branch: "ada/filtered",
      base: "main",
      lockReason: "verdikt:1",
      create: true,
      force: false,
    });
    await world.port.unlockWorktree({ ...repository, path });
    const later = new Date(Date.now() + 60_000);
    await utimes(join(path, "asset.big"), later, later);

    await expect(
      world.port.removeWorktree({ ...repository, path, force: false }),
    ).resolves.toBe("dirty");
  });
});

describe("CliGitAdapter's uncommitted files on this device's git", () => {
  let world: World;
  let repository: GitRepositoryInput;
  let path: string;

  afterEach(async () => {
    await world.close();
  });

  async function begin(name: string): Promise<void> {
    world = await onDisk();
    repository = await world.repository();
    path = world.place(name);
    await expect(
      world.port.addWorktree({
        ...repository,
        path,
        branch: `ada/${name}`,
        base: "main",
        lockReason: `verdikt:${name}`,
        create: true,
        force: false,
      }),
    ).resolves.toBeNull();
  }

  function uncommitted(timeoutMs?: number) {
    return world.port.uncommitted({
      git: repository.git,
      worktree: path,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    });
  }

  it("names an added, a deleted and an untracked file in a new folder, and counts their lines", async () => {
    await begin("kinds");
    await writeFile(join(path, "staged.txt"), "one\ntwo\n");
    git(path, "add", "staged.txt");
    await rm(join(path, "file.txt"));
    await mkdir(join(path, "notes", "deep"), { recursive: true });
    await writeFile(join(path, "notes", "deep", "draft.md"), "a\nb\nc");

    const found = await uncommitted();

    expect(found).toEqual({
      kind: "listed",
      files: expect.arrayContaining([
        { path: "staged.txt", status: "added", added: 2, removed: 0 },
        { path: "file.txt", status: "deleted", added: 0, removed: 1 },
        {
          path: "notes/deep/draft.md",
          status: "untracked",
          added: 3,
          removed: 0,
        },
      ]) as unknown,
      total: 3,
    });
  });

  it("counts no line in a binary file, tracked or not", async () => {
    await begin("binary");
    await writeFile(join(path, "file.txt"), new Uint8Array([0, 1, 2, 10]));
    await writeFile(join(path, "logo.png"), new Uint8Array([137, 80, 0, 10]));

    const found = await uncommitted();

    expect(found).toEqual({
      kind: "listed",
      files: expect.arrayContaining([
        { path: "file.txt", status: "modified", added: null, removed: null },
        { path: "logo.png", status: "untracked", added: null, removed: null },
      ]) as unknown,
      total: 2,
    });
  });

  it("lists the first two hundred of three hundred untracked files, well within its deadline", async () => {
    await begin("many");
    await Promise.all(
      Array.from({ length: 300 }, (_, index) =>
        writeFile(join(path, `file-${String(index)}.txt`), "line\n"),
      ),
    );

    const found = await uncommitted();

    expect(found.kind).toBe("listed");
    expect(found).toMatchObject({ total: 300 });
    expect("files" in found ? found.files : []).toHaveLength(200);
  });

  it("sees untracked files the repository hides from status, and a dirty submodule", async () => {
    await begin("hidden");
    const library = join(path, "..", "library");
    git(path, "init", "--quiet", "--initial-branch=main", library);
    await writeFile(join(library, "lib.txt"), "lib\n");
    git(library, "add", "lib.txt");
    git(library, "commit", "--quiet", "-m", "lib");
    git(
      path,
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "add",
      "--quiet",
      library,
      "vendor/lib",
    );
    git(path, "commit", "--quiet", "-m", "submodule");
    git(path, "config", "status.showUntrackedFiles", "no");
    await writeFile(join(path, "vendor", "lib", "lib.txt"), "changed\n");
    await writeFile(join(path, "new.txt"), "new\n");

    const found = await uncommitted();

    expect(found).toMatchObject({
      kind: "listed",
      files: expect.arrayContaining([
        expect.objectContaining({ path: "vendor/lib", status: "modified" }),
        { path: "new.txt", status: "untracked", added: 1, removed: 0 },
      ]) as unknown,
      total: 2,
    });
  });

  it("pays for its emptied filters: a filtered file whose date moved looks modified", async () => {
    await begin("filtered");
    const { root } = repository;
    git(root, "config", "filter.upper.clean", "tr a-z A-Z");
    git(root, "config", "filter.upper.smudge", "tr A-Z a-z");
    await writeFile(join(path, ".gitattributes"), "*.big filter=upper\n");
    await writeFile(join(path, "asset.big"), "stored upper\n");
    git(path, "add", ".gitattributes", "asset.big");
    git(path, "commit", "--quiet", "-m", "filtered");
    const later = new Date(Date.now() + 60_000);
    await utimes(join(path, "asset.big"), later, later);

    await expect(uncommitted()).resolves.toMatchObject({
      kind: "listed",
      files: [{ path: "asset.big", status: "modified" }],
    });
  });

  it("says it timed out when its deadline is too short", async () => {
    await begin("slow");

    await expect(uncommitted(1)).resolves.toEqual({ kind: "timed-out" });
  });
});

async function writeScript(path: string, body: string): Promise<void> {
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
}

describe("CliGitAdapter's checkout on this device's git", () => {
  const MANY = 1500;
  const names = Array.from(
    { length: MANY },
    (_, at) => `many/${"long-name-".repeat(15)}${String(at)}.ts`,
  );
  let world: World;
  let repository: GitRepositoryInput;

  afterEach(async () => {
    await world.close();
  });

  async function begin({ files }: { files: string[] }): Promise<string> {
    world = await onDisk();
    repository = await world.repository();
    const { root } = repository;
    const blob = git(root, "rev-parse", "HEAD:file.txt");
    spawnSync("git", ["update-index", "--index-info"], {
      cwd: root,
      env: SETUP_ENV,
      input: files.map((name) => `100644 ${blob}\t${name}\n`).join(""),
    });
    git(root, "commit", "--quiet", "--allow-empty", "-m", "files");
    return root;
  }

  async function checkedOut(name: string): Promise<string> {
    const path = world.place(name);
    await expect(
      world.port.addWorktree({
        ...repository,
        path,
        branch: `ada/${name}`,
        base: "main",
        lockReason: `verdikt:${name}`,
        create: true,
        force: false,
      }),
    ).resolves.toBeNull();
    return path;
  }

  it.each([
    { repo: "of many files", files: names, scope: "nowhere", workers: "4" },
    { repo: "of many files", files: names, scope: "globally", workers: "3" },
    { repo: "of many files", files: names, scope: "locally", workers: "3" },
    { repo: "of few files", files: [], scope: "nowhere", workers: "" },
  ])(
    "asks for '$workers' workers in a repository $repo whose checkout.workers is set $scope",
    async ({ files, scope, workers }) => {
      const root = await begin({ files });
      const told = join(root, "..", "workers");
      await writeScript(
        join(root, ".git", "hooks", "post-checkout"),
        `git config --get checkout.workers > '${told}' || true`,
      );
      if (scope === "globally") {
        const settings = join(root, "..", ".gitconfig");
        await writeFile(settings, "[checkout]\n\tworkers = 3\n");
      }
      if (scope === "locally") {
        git(root, "config", "checkout.workers", "3");
      }

      await checkedOut("workers");

      expect((await readFile(told, "utf8")).trim()).toBe(workers);
    },
  );

  it("writes with several workers what one would: files, links, executables and filtered files", async () => {
    const root = await begin({ files: names });
    git(root, "config", "filter.upper.clean", "tr A-Z a-z");
    git(root, "config", "filter.upper.smudge", "tr a-z A-Z");
    await writeFile(join(root, ".gitattributes"), "*.big filter=upper\n");
    await writeFile(join(root, "asset.big"), "ASSET\n");
    await writeScript(join(root, "run.sh"), "exit 0");
    await symlink("run.sh", join(root, "link"));
    git(root, "add", ".gitattributes", "asset.big", "run.sh", "link");
    git(root, "commit", "--quiet", "-m", "special files");

    const path = await checkedOut("many");

    expect(git(path, "status", "--porcelain")).toBe("");
    const read = await Promise.all(
      names.map((name) => readFile(join(path, name), "utf8")),
    );
    expect(new Set(read)).toEqual(new Set(["content\n"]));
    await expect(readFile(join(path, "asset.big"), "utf8")).resolves.toBe(
      "ASSET\n",
    );
    await expect(readlink(join(path, "link"))).resolves.toBe("run.sh");
    const { mode } = await stat(join(path, "run.sh"));
    expect(mode & 0o111).toBe(0o111);
  });
});

describe("CliGitAdapter's branches on this device's git", () => {
  let world: World;
  let repository: GitRepositoryInput;

  afterEach(async () => {
    await world.close();
  });

  async function withRemotes(...remotes: string[]): Promise<void> {
    world = await onDisk();
    repository = await world.repository();
    for (const remote of remotes) {
      git(repository.root, "remote", "add", remote, "/nowhere/never-fetched");
      git(
        repository.root,
        "update-ref",
        `refs/remotes/${remote}/ada/remote`,
        "HEAD",
      );
    }
  }

  it("finds a branch held by one remote only, and on two as ambiguous", async () => {
    await withRemotes("origin");
    await expect(
      world.port.branchPlace({ ...repository, branch: "ada/remote" }),
    ).resolves.toBe("remote");
    await world.close();

    await withRemotes("origin", "fork");
    await expect(
      world.port.branchPlace({ ...repository, branch: "ada/remote" }),
    ).resolves.toBe("ambiguous");
  });

  it("adds a worktree onto a branch only a remote holds, which git then holds locally", async () => {
    await withRemotes("origin");
    const path = world.place("remote");

    await expect(
      world.port.addWorktree({
        ...repository,
        path,
        branch: "ada/remote",
        base: "ada/remote",
        lockReason: "verdikt:remote",
        create: false,
        force: false,
      }),
    ).resolves.toBeNull();

    await expect(
      world.port.branchPlace({ ...repository, branch: "ada/remote" }),
    ).resolves.toBe("local");
    const entries = await world.port.worktrees(repository);
    expect(entries?.[1]).toMatchObject({ path, branch: "ada/remote" });
  });
});
