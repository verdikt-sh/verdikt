import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { CliGitAdapter } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import {
  FAKE_GIT,
  FakeGitAdapter,
} from "@repo/core/modules/git/adapters/git/fake-git.adapter";
import type { GitPort } from "@repo/core/modules/git/adapters/git/git.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

interface RepositoryOptions {
  userName: string | null;
  origin: boolean;
  originUrl?: string;
}

interface Worktree {
  branch: string;
  lockReason: string;
}

interface World {
  port: GitPort;
  git: string;
  searchPath: string;
  repository: (options: RepositoryOptions) => Promise<string>;
  insideOf: (root: string) => Promise<string>;
  linkTo: (root: string) => Promise<string>;
  bare: () => Promise<string>;
  plainFolder: () => Promise<string>;
  branch: (root: string, name: string) => Promise<void>;
  occupy: (path: string) => Promise<void>;
  place: (name: string) => string;
  worktree: (root: string, path: string) => Promise<Worktree | null>;
  commitOf: (root: string) => string;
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

const HOOK_EVENTS = [
  "applypatch-msg",
  "pre-applypatch",
  "post-applypatch",
  "pre-commit",
  "pre-merge-commit",
  "prepare-commit-msg",
  "commit-msg",
  "post-commit",
  "pre-rebase",
  "post-checkout",
  "post-merge",
  "pre-push",
  "pre-receive",
  "update",
  "proc-receive",
  "post-receive",
  "post-update",
  "reference-transaction",
  "push-to-checkout",
  "pre-auto-gc",
  "post-rewrite",
  "post-index-change",
];

function foldsCase(): boolean {
  const folder = mkdtempSync(join(tmpdir(), "verdikt-case-"));
  try {
    writeFileSync(join(folder, "a"), "");
    return existsSync(join(folder, "A"));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const DISK_FOLDS_CASE = foldsCase();

const USAGE_ERROR = 129;

function runsConfigHooks(): boolean {
  const folder = mkdtempSync(join(tmpdir(), "verdikt-hooks-"));
  try {
    spawnSync("git", ["init", "--quiet"], { cwd: folder });
    const listed = spawnSync("git", ["hook", "list", "pre-commit"], {
      cwd: folder,
    });
    return listed.status !== USAGE_ERROR;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const CONFIG_HOOKS = runsConfigHooks();

async function script(path: string, body: string): Promise<void> {
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
}

async function setTrap(root: string, markers: string): Promise<void> {
  const mark = (what: string): string => `echo ${what} >> '${markers}'`;
  const hooks = join(dirname(root), "trap-hooks");
  await mkdir(hooks, { recursive: true });
  for (const event of HOOK_EVENTS) {
    await script(join(hooks, event), mark(event));
    await script(join(root, ".git", "hooks", event), mark(event));
    git(root, "config", "--add", "hook.trap.event", event);
  }
  git(root, "config", "hook.trap.command", mark("config-hook"));
  git(root, "config", "core.hooksPath", hooks);
  await script(join(hooks, "fsmonitor"), mark("fsmonitor"));
  git(root, "config", "core.fsmonitor", join(hooks, "fsmonitor"));
  await writeFile(join(root, ".gitattributes"), "* filter=trap diff=trap\n");
  await writeFile(join(root, "file.txt"), "content\n");
  git(root, "config", "filter.trap.clean", `${mark("filter")}; cat`);
  git(root, "config", "filter.trap.smudge", `${mark("filter")}; cat`);
  git(root, "config", "diff.trap.textconv", `${mark("textconv")}; cat`);
}

async function marked(markers: string): Promise<string[]> {
  try {
    return [...new Set((await readFile(markers, "utf8")).split("\n"))]
      .filter((line) => line !== "")
      .toSorted();
  } catch {
    return [];
  }
}

async function onDisk(): Promise<World> {
  const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-git-")));
  const bed = await bootRealProcessService();
  let count = 0;
  const fresh = async (name: string): Promise<string> => {
    count += 1;
    const folder = join(top, `${name}-${String(count)}`);
    await mkdir(folder, { recursive: true });
    return folder;
  };
  const shell = {
    whenUsable: () => Promise.resolve(),
    agentEnvironment: (extra: Record<string, string>) => ({
      PATH: SETUP_ENV.PATH,
      HOME: top,
      ...extra,
    }),
  };
  const port = new CliGitAdapter({
    processes: bed.service,
    shell,
    logger: new FakeLoggerAdapter(),
    needsDeveloperTools: false,
  });
  return {
    port,
    git: (await port.locate(SETUP_ENV.PATH)) ?? "git",
    searchPath: SETUP_ENV.PATH,
    repository: async ({ userName, origin, originUrl }) => {
      const root = await fresh("repo");
      git(root, "init", "--quiet", "--initial-branch=main");
      if (userName !== null) {
        git(root, "config", "user.name", userName);
      }
      if (originUrl !== undefined) {
        git(root, "remote", "add", "origin", originUrl);
      }
      git(root, "commit", "--quiet", "--allow-empty", "-m", "first");
      if (origin) {
        git(root, "update-ref", "refs/remotes/origin/trunk", "HEAD");
        git(
          root,
          "symbolic-ref",
          "refs/remotes/origin/HEAD",
          "refs/remotes/origin/trunk",
        );
      }
      return root;
    },
    insideOf: async (root) => {
      const folder = join(root, "src", "deep");
      await mkdir(folder, { recursive: true });
      return folder;
    },
    linkTo: async (root) => {
      count += 1;
      const link = join(top, `link-${String(count)}`);
      await symlink(root, link);
      return link;
    },
    bare: async () => {
      const folder = await fresh("bare");
      git(folder, "init", "--quiet", "--bare");
      return folder;
    },
    plainFolder: () => fresh("plain"),
    branch: async (root, name) => {
      git(root, "branch", name);
    },
    occupy: async (path) => {
      await mkdir(path, { recursive: true });
      await writeFile(join(path, "keep"), "taken");
    },
    place: (name) => join(top, "worktrees", name),
    worktree: async (root, path) => {
      const blocks = git(root, "worktree", "list", "--porcelain").split("\n\n");
      const block = blocks.find((lines) =>
        lines.split("\n").includes(`worktree ${path}`),
      );
      if (block === undefined) {
        return null;
      }
      const lines = block.split("\n");
      return {
        branch:
          lines
            .find((line) => line.startsWith("branch "))
            ?.replace("branch refs/heads/", "") ?? "",
        lockReason:
          lines
            .find((line) => line.startsWith("locked"))
            ?.replace(/^locked ?/u, "") ?? "",
      };
    },
    commitOf: (root) => git(root, "rev-parse", "HEAD").trim(),
    close: async () => {
      await bed.close();
      await rm(top, { recursive: true, force: true });
    },
  };
}

function inMemory(): Promise<World> {
  const port = new FakeGitAdapter();
  let count = 0;
  const fresh = (name: string): string => {
    count += 1;
    return `/fake/${name}-${String(count)}`;
  };
  const plain = new Set<string>();
  const world: World = {
    port,
    git: FAKE_GIT,
    searchPath: "/fake/empty:/fake/bin",
    repository: ({ userName, origin, originUrl }) => {
      const root = fresh("repo");
      port.addRepository({
        root,
        folders: [`${root}/src/deep`],
        userName,
        originHead: origin ? "origin/trunk" : null,
        originUrl: originUrl ?? null,
      });
      return Promise.resolve(root);
    },
    insideOf: (root) => Promise.resolve(`${root}/src/deep`),
    linkTo: (root) => {
      const link = fresh("link");
      port.addRepository({ root, folders: [`${root}/src/deep`, link] });
      return Promise.resolve(link);
    },
    bare: () => Promise.resolve(fresh("bare")),
    plainFolder: () => {
      const folder = fresh("plain");
      plain.add(folder);
      return Promise.resolve(folder);
    },
    branch: async (root, name) => {
      const repository = await port.branches({ git: FAKE_GIT, root });
      port.addRepository({
        root,
        folders: [`${root}/src/deep`],
        branches: [...repository, name],
      });
    },
    occupy: (path) => {
      port.takenPaths.add(path);
      return Promise.resolve();
    },
    place: (name) => `/fake/worktrees/${name}`,
    worktree: (root, path) => {
      const found = port
        .worktreesOf(root)
        .find((worktree) => worktree.path === path);
      return Promise.resolve(
        found === undefined
          ? null
          : { branch: found.branch, lockReason: found.lockReason ?? "" },
      );
    },
    commitOf: (root) => port.headOf(root) ?? "",
    close: () => Promise.resolve(),
  };
  return Promise.resolve(world);
}

describe.each([
  { name: "CliGitAdapter", create: onDisk },
  { name: "FakeGitAdapter", create: inMemory },
])("$name keeps the git port's contract", ({ create }) => {
  let world: World;

  afterEach(async () => {
    await world.close();
  });

  async function repository(
    options: Partial<RepositoryOptions> = {},
  ): Promise<string> {
    world = await create();
    return world.repository({ userName: null, origin: false, ...options });
  }

  it("finds the first git of a search path, and the version it prints", async () => {
    world = await create();

    const found = await world.port.locate(world.searchPath);

    expect(found).toBe(world.git);
    await expect(world.port.version(world.git)).resolves.toMatch(
      /^git version \d+\.\d+/u,
    );
  });

  it("finds no git on a search path without one", async () => {
    world = await create();

    await expect(world.port.locate("/nowhere:relative")).resolves.toBeNull();
  });

  it("finds the root of the main checkout from a folder inside it", async () => {
    const root = await repository();

    await expect(
      world.port.findRepository({
        git: world.git,
        folder: await world.insideOf(root),
      }),
    ).resolves.toEqual({ root });
  });

  it("finds the same root through a symbolic link to the repository, so the trust kept under it holds", async () => {
    const root = await repository();

    await expect(
      world.port.findRepository({
        git: world.git,
        folder: await world.linkTo(root),
      }),
    ).resolves.toEqual({ root });
  });

  it("finds the main checkout from one of its worktrees", async () => {
    const root = await repository();
    const path = world.place("from-worktree");
    await world.port.addWorktree({
      git: world.git,
      root,
      path,
      branch: "ada/from-worktree",
      base: "main",
      lockReason: "verdikt:1",
      create: true,
      force: false,
    });

    await expect(
      world.port.findRepository({ git: world.git, folder: path }),
    ).resolves.toEqual({ root });
  });

  it("finds no repository in a plain folder or a bare repository", async () => {
    world = await create();

    await expect(
      world.port.findRepository({
        git: world.git,
        folder: await world.plainFolder(),
      }),
    ).resolves.toBeNull();
    await expect(
      world.port.findRepository({ git: world.git, folder: await world.bare() }),
    ).resolves.toBeNull();
  });

  it("reads the user's name, and null when the repository has none", async () => {
    const named = await repository({ userName: "Ada Lovelace" });
    const anonymous = await world.repository({ userName: null, origin: false });

    await expect(
      world.port.userName({ git: world.git, root: named }),
    ).resolves.toBe("Ada Lovelace");
    await expect(
      world.port.userName({ git: world.git, root: anonymous }),
    ).resolves.toBeNull();
  });

  it("reads the URL of origin, and null when the repository has no origin", async () => {
    const cloned = await repository({
      originUrl: "git@github.com:verdikt-sh/verdikt.git",
    });
    const local = await world.repository({ userName: null, origin: false });

    await expect(
      world.port.originUrl({ git: world.git, root: cloned }),
    ).resolves.toBe("git@github.com:verdikt-sh/verdikt.git");
    await expect(
      world.port.originUrl({ git: world.git, root: local }),
    ).resolves.toBeNull();
  });

  it("reads the URL of every remote, and none when the repository has none", async () => {
    const cloned = await repository({
      originUrl: "git@github.com:verdikt-sh/verdikt.git",
    });
    const local = await world.repository({ userName: null, origin: false });

    await expect(
      world.port.remoteUrls({ git: world.git, root: cloned }),
    ).resolves.toEqual(["git@github.com:verdikt-sh/verdikt.git"]);
    await expect(
      world.port.remoteUrls({ git: world.git, root: local }),
    ).resolves.toEqual([]);
  });

  it("refuses to tell the remotes it could not read", async () => {
    await repository();
    const plain = await world.plainFolder();

    await expect(
      world.port.remoteUrls({ git: world.git, root: plain }),
    ).rejects.toThrow("git could not read the remotes");
  });

  it("reads the commit HEAD points at, and null in a plain folder", async () => {
    const root = await repository();
    const plain = await world.plainFolder();

    const head = await world.port.head({ git: world.git, root });

    expect(head).toMatch(/^[0-9a-f]{40}$/u);
    expect(head).toBe(world.commitOf(root));
    await expect(
      world.port.head({ git: world.git, root: plain }),
    ).resolves.toBeNull();
  });

  it("takes origin/HEAD as the base, else the current branch", async () => {
    const withOrigin = await repository({ origin: true });
    const local = await world.repository({ userName: null, origin: false });

    await expect(
      world.port.defaultBase({ git: world.git, root: withOrigin }),
    ).resolves.toBe("origin/trunk");
    await expect(
      world.port.defaultBase({ git: world.git, root: local }),
    ).resolves.toBe("main");
  });

  it("lists the local branches", async () => {
    const root = await repository();
    await world.branch(root, "ada/older");

    await expect(
      world.port.branches({ git: world.git, root }),
    ).resolves.toEqual(["ada/older", "main"]);
  });

  it("adds a worktree on a new branch, locked with its reason", async () => {
    const root = await repository();
    const path = world.place("rate-limit");

    await expect(
      world.port.addWorktree({
        git: world.git,
        root,
        path,
        branch: "ada/rate-limit",
        base: "main",
        lockReason: "verdikt:0193",
        create: true,
        force: false,
      }),
    ).resolves.toBeNull();

    await expect(world.worktree(root, path)).resolves.toEqual({
      branch: "ada/rate-limit",
      lockReason: "verdikt:0193",
    });
    await expect(
      world.port.branches({ git: world.git, root }),
    ).resolves.toContain("ada/rate-limit");
  });

  it("says the repository is missing", async () => {
    world = await create();

    await expect(
      world.port.addWorktree({
        git: world.git,
        root: await world.plainFolder(),
        path: world.place("lost"),
        branch: "ada/lost",
        base: "main",
        lockReason: "verdikt:1",
        create: true,
        force: false,
      }),
    ).resolves.toBe("repo-missing");
  });

  it("says the base is missing", async () => {
    const root = await repository();

    await expect(
      world.port.addWorktree({
        git: world.git,
        root,
        path: world.place("no-base"),
        branch: "ada/no-base",
        base: "release",
        lockReason: "verdikt:1",
        create: true,
        force: false,
      }),
    ).resolves.toBe("base-missing");
  });

  it("says the path is taken", async () => {
    const root = await repository();
    const path = world.place("taken");
    await world.occupy(path);

    await expect(
      world.port.addWorktree({
        git: world.git,
        root,
        path,
        branch: "ada/taken",
        base: "main",
        lockReason: "verdikt:1",
        create: true,
        force: false,
      }),
    ).resolves.toBe("path-taken");
  });

  it.skipIf(create === onDisk && !DISK_FOLDS_CASE)(
    "says the branch is unavailable when the branch exists in another case",
    async () => {
      const root = await repository();
      await world.branch(root, "Ada/Shout");

      await expect(
        world.port.addWorktree({
          git: world.git,
          root,
          path: world.place("unavailable-ada-shout"),
          branch: "ada/shout",
          base: "main",
          lockReason: "verdikt:1",
          create: true,
          force: false,
        }),
      ).resolves.toBe("branch-unavailable");
    },
  );

  it.each([
    {
      why: "the branch exists",
      existing: "ada/taken-branch",
      wanted: "ada/taken-branch",
    },
    {
      why: "a branch named after its first part exists",
      existing: "ada",
      wanted: "ada/nested",
    },
    {
      why: "a branch nested under its name exists",
      existing: "ada/nested",
      wanted: "ada",
    },
  ])(
    "says the branch is unavailable when $why",
    async ({ existing, wanted }) => {
      const root = await repository();
      await world.branch(root, existing);

      await expect(
        world.port.addWorktree({
          git: world.git,
          root,
          path: world.place(`unavailable-${wanted.replaceAll("/", "-")}`),
          branch: wanted,
          base: "main",
          lockReason: "verdikt:1",
          create: true,
          force: false,
        }),
      ).resolves.toBe("branch-unavailable");
    },
  );
});

describe("CliGitAdapter on this device's git", () => {
  let world: World;

  afterEach(async () => {
    await world.close();
  });

  it("fires no hook, fsmonitor, filter or textconv on any read, in a repository that declares them all", async () => {
    world = await onDisk();
    const root = await world.repository({ userName: null, origin: true });
    const markers = join(dirname(root), "markers");
    await setTrap(root, markers);
    const stale = world.place("stale");
    git(root, "worktree", "add", "--quiet", "-b", "stale", stale);
    await rm(stale, { recursive: true, force: true });
    git(root, "add", "--all");
    git(root, "commit", "--quiet", "-m", "trap");
    await writeFile(join(root, "file.txt"), "changed\n");
    git(root, "status", "--short");
    git(root, "diff");
    expect(await marked(markers)).toEqual(
      expect.arrayContaining([
        ...(CONFIG_HOOKS ? ["config-hook"] : []),
        "filter",
        "fsmonitor",
        "post-commit",
        "textconv",
      ]),
    );
    const repository = { git: world.git, root };
    const kept = world.place("kept");
    const dirtied = world.place("dirtied");
    for (const [path, branch] of [
      [kept, "ada/kept"],
      [dirtied, "ada/dirtied"],
    ] as const) {
      await world.port.addWorktree({
        ...repository,
        path,
        branch,
        base: "main",
        lockReason: "verdikt:1",
        create: true,
        force: false,
      });
    }
    await writeFile(join(kept, "file.txt"), "edited!\n");
    await writeFile(join(dirtied, "file.txt"), "edited!\n");
    await rm(markers, { force: true });

    await world.port.version(world.git);
    await world.port.findRepository({ git: world.git, folder: root });
    await world.port.defaultBase(repository);
    await world.port.branches(repository);
    await world.port.worktrees(repository);
    await expect(
      world.port.uncommitted({ git: world.git, worktree: dirtied }),
    ).resolves.toMatchObject({ kind: "listed", total: 1 });
    await expect(
      world.port.branchPlace({ ...repository, branch: "ada/dirtied" }),
    ).resolves.toBe("local");
    for (const path of [kept, dirtied]) {
      await world.port.unlockWorktree({ ...repository, path });
    }
    await world.port.lockWorktree({ ...repository, path: kept, reason: "x" });
    await world.port.unlockWorktree({ ...repository, path: kept });
    await world.port.removeWorktree({
      ...repository,
      path: kept,
      force: false,
    });
    await world.port.removeWorktree({
      ...repository,
      path: dirtied,
      force: true,
    });
    await world.port.addWorktree({
      ...repository,
      path: world.place("trapped"),
      branch: "ada/trapped",
      base: "release",
      lockReason: "verdikt:1",
      create: true,
      force: false,
    });

    await expect(marked(markers)).resolves.toEqual([]);
  });

  it("lists no branch of a bare repository, which it never opens unless told to", async () => {
    world = await onDisk();
    const root = await world.repository({ userName: null, origin: false });
    const bare = join(dirname(root), "clone.git");
    git(dirname(root), "clone", "--quiet", "--bare", root, bare);
    expect(git(bare, "for-each-ref", "refs/heads")).not.toBe("");

    await expect(
      world.port.branches({ git: world.git, root: bare }),
    ).resolves.toEqual([]);
  });

  it("keeps a worktree whose post-checkout hook failed, since git checked it out", async () => {
    world = await onDisk();
    const root = await world.repository({ userName: null, origin: false });
    const hook = join(root, ".git", "hooks", "post-checkout");
    await writeFile(hook, "#!/bin/sh\nexit 1\n");
    await chmod(hook, 0o755);
    const path = world.place("hooked");

    await expect(
      world.port.addWorktree({
        git: world.git,
        root,
        path,
        branch: "ada/hooked",
        base: "main",
        lockReason: "verdikt:1",
        create: true,
        force: false,
      }),
    ).resolves.toBeNull();
    await expect(world.worktree(root, path)).resolves.toEqual({
      branch: "ada/hooked",
      lockReason: "verdikt:1",
    });
  });
});
