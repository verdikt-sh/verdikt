import { spawnSync } from "node:child_process";
import {
  access,
  chmod,
  constants,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { CliGitSwitchAdapter } from "@repo/core/modules/git/adapters/git-switch/cli-git-switch.adapter";
import type {
  GitCheckpoint,
  GitObstacle,
} from "@repo/core/modules/git/adapters/git-switch/git-switch.port";
import { CliGitAdapter } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

const DOCUMENTS = ".verdikt/tasks/login";

function run(cwd: string, args: readonly string[]) {
  return spawnSync("git", args, { cwd, env: ENV });
}

function git(cwd: string, ...args: string[]): string {
  const result = run(cwd, args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trimEnd();
}

describe("CliGitSwitchAdapter, on a real repository", () => {
  let top: string;
  let root: string;
  let bed: Awaited<ReturnType<typeof bootRealProcessService>>;
  let port: CliGitSwitchAdapter;
  let commits: CliGitAdapter;

  async function write(files: Record<string, string>): Promise<void> {
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
  }

  async function read(path: string): Promise<string | null> {
    return readFile(join(root, path), "utf8").catch(() => null);
  }

  function repo() {
    return { git: "git", root };
  }

  async function checkpoint(): Promise<GitCheckpoint> {
    const taken = await port.checkpoint({
      ...repo(),
      message: "verdikt checkpoint",
      folders: [DOCUMENTS],
    });
    if (taken === null) throw new Error("no checkpoint");
    return taken;
  }

  async function obstacleTo(target: string): Promise<GitObstacle | null> {
    const now = await checkpoint();
    return port.obstacle({ ...repo(), from: now.commit, to: target });
  }

  function filesOf(commit: string): string[] {
    return git(root, "ls-tree", "-r", "--name-only", commit).split("\n");
  }

  function status(): string {
    return git(root, "status", "--porcelain=v1", "--untracked-files=all");
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-switch-")));
    root = join(top, "repo");
    await mkdir(root);
    bed = await bootRealProcessService();
    const options = {
      processes: bed.service,
      shell: {
        whenUsable: () => Promise.resolve(),
        earlyEnvironment: () => null,
        agentEnvironment: (extra: Record<string, string>) => ({
          PATH: ENV.PATH,
          HOME: top,
          ...extra,
        }),
      },
      logger: new FakeLoggerAdapter(),
      needsDeveloperTools: false,
    };
    port = new CliGitSwitchAdapter(options);
    commits = new CliGitAdapter(options);
    git(root, "init", "--quiet", "--initial-branch=login");
    await write({
      ".gitignore": "node_modules/\n.env\n.verdikt/tasks/\n",
      "app.ts": "one\n",
      "old.ts": "old\n",
    });
    git(root, "add", "--all");
    git(root, "commit", "--quiet", "-m", "first");
  });

  afterEach(async () => {
    await bed.close();
    await rm(top, { recursive: true, force: true });
  });

  describe("a checkpoint", () => {
    it("holds staged, changed, new and deleted files with the documents, and moves neither the branch, the commits nor the index", async () => {
      await write({ "app.ts": "staged\n" });
      git(root, "add", "app.ts");
      await write({
        "app.ts": "changed after\n",
        "new.ts": "new\n",
        ".env": "SECRET=1\n",
        "node_modules/a.js": "a\n",
        [`${DOCUMENTS}/plan.md`]: "the plan\n",
      });
      await rm(join(root, "old.ts"));
      const before = status();
      const index = await readFile(join(root, ".git/index"));
      const log = git(root, "log", "--format=%H", "--branches");

      const taken = await checkpoint();

      expect(await readFile(join(root, ".git/index"))).toEqual(index);
      expect(taken.branch).toBe("login");
      expect(taken.head).toBe(git(root, "rev-parse", "HEAD"));
      expect(filesOf(taken.commit)).toEqual([
        ".gitignore",
        `${DOCUMENTS}/plan.md`,
        "app.ts",
        "new.ts",
      ]);
      expect(git(root, "show", `${taken.commit}:app.ts`)).toBe("changed after");
      expect(git(root, "show", `${taken.commit}^2:app.ts`)).toBe("staged");
      expect(git(root, "rev-parse", `${taken.commit}^1`)).toBe(taken.head);
      expect(git(root, "symbolic-ref", "HEAD")).toBe("refs/heads/login");
      expect(git(root, "log", "--format=%H", "--branches")).toBe(log);
      expect(status()).toBe(before);
      expect(await read(".env")).toBe("SECRET=1\n");
    });

    it("has one parent when nothing is staged, and works with no document and a detached HEAD", async () => {
      git(root, "checkout", "--quiet", "--detach");

      const taken = await checkpoint();

      expect(taken.branch).toBeNull();
      expect(
        git(root, "rev-list", "--parents", "--max-count=1", taken.commit),
      ).toBe(`${taken.commit} ${taken.head}`);
    });
  });

  describe("the operation under way", () => {
    it.each([
      ["merge", ["merge", "other"]],
      ["rebase", ["rebase", "other"]],
      ["cherry-pick", ["cherry-pick", "other"]],
    ] as const)("tells a %s stopped on a conflict", async (name, command) => {
      git(root, "checkout", "--quiet", "-b", "other");
      await write({ "app.ts": "theirs\n" });
      git(root, "commit", "--quiet", "-am", "theirs");
      git(root, "checkout", "--quiet", "login");
      await write({ "app.ts": "ours\n" });
      git(root, "commit", "--quiet", "-am", "ours");
      await expect(port.operation(repo())).resolves.toBeNull();

      expect(run(root, command).status).not.toBe(0);

      await expect(port.operation(repo())).resolves.toBe(name);
    });

    it("tells a merge under way in a linked worktree, not in the one beside it", async () => {
      const linked = join(top, "linked");
      git(root, "worktree", "add", "--quiet", "-b", "linked", linked);
      await writeFile(join(linked, "app.ts"), "theirs\n");
      git(linked, "commit", "--quiet", "-am", "theirs");
      await write({ "app.ts": "ours\n" });
      git(root, "commit", "--quiet", "-am", "ours");
      run(linked, ["merge", "login"]);

      await expect(port.operation({ git: "git", root: linked })).resolves.toBe(
        "merge",
      );
      await expect(port.operation(repo())).resolves.toBeNull();
    });
  });

  describe("what stands in the way of a switch", () => {
    it("is nothing when files change, come and go, one in place of a folder and one renamed by its case", async () => {
      await write({ "lib/a.ts": "a\n", "Case.ts": "case\n" });
      const target = await checkpoint();
      await rm(join(root, "lib"), { recursive: true });
      await rm(join(root, "Case.ts"));
      await write({ lib: "a file\n", "case.ts": "case\n", "app.ts": "two\n" });

      await expect(obstacleTo(target.commit)).resolves.toBeNull();
    });

    it("is an ignored file at the place of a file that comes back", async () => {
      await write({ "notes.txt": "kept by the checkpoint\n" });
      const target = await checkpoint();
      await write({ ".gitignore": "notes.txt\n", "notes.txt": "the user's\n" });

      await expect(obstacleTo(target.commit)).resolves.toEqual({
        kind: "in-the-way",
        paths: ["notes.txt"],
      });
    });

    it("is a folder holding ignored files at the place of a file that comes back", async () => {
      await write({ out: "a file\n" });
      const target = await checkpoint();
      await rm(join(root, "out"));
      await write({
        ".gitignore": "*.log\n",
        "out/a.ts": "a\n",
        "out/b.log": "the user's\n",
      });

      await expect(obstacleTo(target.commit)).resolves.toEqual({
        kind: "in-the-way",
        paths: ["out"],
      });
    });

    it("is an ignored file at the place of a folder that comes back", async () => {
      await write({ "out/a.ts": "a\n" });
      const target = await checkpoint();
      await rm(join(root, "out"), { recursive: true });
      await write({ ".gitignore": "out\n", out: "the user's\n" });

      await expect(obstacleTo(target.commit)).resolves.toEqual({
        kind: "in-the-way",
        paths: ["out/a.ts"],
      });
    });

    it("is a file git was told to look away from", async () => {
      const target = await checkpoint();
      await write({ "app.ts": "two\n" });
      git(root, "commit", "--quiet", "-am", "two");
      git(root, "update-index", "--assume-unchanged", "app.ts");

      await expect(obstacleTo(target.commit)).resolves.toEqual({
        kind: "set-aside",
        paths: ["app.ts"],
      });
    });

    it("is a file a filter of the repository rewrites", async () => {
      await write({ ".gitattributes": "*.psd filter=big\n", "a.psd": "one\n" });
      git(root, "config", "filter.big.smudge", "cat");
      const target = await checkpoint();
      await write({ "a.psd": "two\n" });

      await expect(obstacleTo(target.commit)).resolves.toEqual({
        kind: "filtered",
        paths: ["a.psd"],
      });
    });

    it("is a nested repository with uncommitted files, or on another commit", async () => {
      const nested = join(root, "lib");
      await mkdir(nested);
      git(nested, "init", "--quiet");
      await writeFile(join(nested, "a.ts"), "a\n");
      git(nested, "add", "--all");
      git(nested, "commit", "--quiet", "-m", "lib");
      git(root, "add", "lib");
      git(root, "commit", "--quiet", "-m", "with lib");
      const target = await checkpoint();
      await expect(obstacleTo(target.commit)).resolves.toBeNull();

      await writeFile(join(nested, "a.ts"), "changed\n");
      await expect(obstacleTo(target.commit)).resolves.toEqual({
        kind: "nested",
        paths: ["lib"],
      });
      git(nested, "commit", "--quiet", "-am", "changed");
      await expect(obstacleTo(target.commit)).resolves.toEqual({
        kind: "nested",
        paths: ["lib"],
      });
    });
  });

  describe("a switch", () => {
    it("makes a branch once, and never moves one that is there", async () => {
      const head = git(root, "rev-parse", "HEAD");
      const branch = { ...repo(), branch: "login-run-2", commit: head };

      await expect(port.createBranch(branch)).resolves.toBe(true);
      await write({ "app.ts": "two\n" });
      git(root, "commit", "--quiet", "-am", "two");
      const moved = git(root, "rev-parse", "HEAD");

      await expect(
        port.createBranch({ ...branch, commit: moved }),
      ).resolves.toBe(false);
      expect(git(root, "rev-parse", "login-run-2")).toBe(head);
      await expect(port.dropBranch({ ...branch, commit: moved })).resolves.toBe(
        false,
      );
      await expect(port.dropBranch(branch)).resolves.toBe(true);
      expect(git(root, "branch", "--format=%(refname:short)")).toBe("login");
    });

    it("puts back the files, the index, the branch and the documents of a checkpoint, and leaves the other branch and the ignored files", async () => {
      await write({ "app.ts": "staged\n" });
      git(root, "add", "app.ts");
      await write({
        "app.ts": "half way\n",
        "draft.ts": "draft\n",
        [`${DOCUMENTS}/plan.md`]: "the plan\n",
      });
      const before = status();
      const target = await checkpoint();
      await write({
        "app.ts": "final\n",
        "node_modules/a.js": "a\n",
        [`${DOCUMENTS}/report.md`]: "the report\n",
      });
      git(root, "add", "--all");
      git(root, "commit", "--quiet", "-m", "run 1");
      const tip = git(root, "rev-parse", "login");
      await write({ "after.ts": "by hand\n" });
      const now = await checkpoint();

      await port.createBranch({
        ...repo(),
        branch: "login-run-2",
        commit: target.head,
      });
      await expect(
        commits.writeTree({ ...repo(), from: now.commit, to: target.commit }),
      ).resolves.toBe(true);
      await expect(
        port.checkOut({
          ...repo(),
          branch: "login-run-2",
          commit: target.head,
          index: `${target.commit}^2`,
        }),
      ).resolves.toBe(true);

      expect(git(root, "symbolic-ref", "--short", "HEAD")).toBe("login-run-2");
      expect(git(root, "rev-parse", "login")).toBe(tip);
      expect(status()).toBe(before);
      expect(await read("app.ts")).toBe("half way\n");
      expect(await read("after.ts")).toBeNull();
      expect(await read("node_modules/a.js")).toBe("a\n");
      expect(await read(`${DOCUMENTS}/plan.md`)).toBe("the plan\n");
      expect(await read(`${DOCUMENTS}/report.md`)).toBeNull();
      expect(git(root, "show", `${now.commit}:after.ts`)).toBe("by hand");
    });

    it("keeps a link, an executable bit and names with spaces, stars and accents", async () => {
      await write({ "a *b é.ts": "odd\n", "run.sh": "#!/bin/sh\n" });
      await chmod(join(root, "run.sh"), 0o755);
      await symlink("app.ts", join(root, "link"));
      const target = await checkpoint();
      await rm(join(root, "link"));
      await rm(join(root, "run.sh"));
      await rm(join(root, "a *b é.ts"));
      const now = await checkpoint();

      await commits.writeTree({
        ...repo(),
        from: now.commit,
        to: target.commit,
      });

      expect(await read("a *b é.ts")).toBe("odd\n");
      expect(await read("link")).toBe("one\n");
      await expect(
        access(join(root, "run.sh"), constants.X_OK),
      ).resolves.toBeUndefined();
    });

    it("comes back to a detached commit", async () => {
      const head = git(root, "rev-parse", "HEAD");

      await port.checkOut({
        ...repo(),
        branch: null,
        commit: head,
        index: head,
      });

      expect(run(root, ["symbolic-ref", "-q", "HEAD"]).status).toBe(1);
      expect(git(root, "rev-parse", "HEAD")).toBe(head);
      expect(git(root, "rev-parse", "login")).toBe(head);
    });
  });

  it("reads some paths as they are on disk over another commit, ignored or not, and nothing else", async () => {
    const base = await checkpoint();
    await write({
      ".gitignore": "",
      "app.ts": "half written\n",
      "node_modules/a.js": "a\n",
      "beside.ts": "beside\n",
    });
    await rm(join(root, "old.ts"));

    const there = await port.snapshotPaths({
      ...repo(),
      base: base.commit,
      paths: ["app.ts", "old.ts", "never.ts", "app.ts/inside.ts"],
      message: "as they are",
    });

    expect(filesOf(there ?? "")).toEqual([".gitignore", "app.ts"]);
    expect(git(root, "show", `${there ?? ""}:app.ts`)).toBe("half written");
    expect(git(root, "show", `${there ?? ""}:.gitignore`)).toContain(
      "node_modules/",
    );
  });

  it("tells what the ignore rules of a commit cover, whatever the worktree ignores now", async () => {
    const { commit } = await checkpoint();
    await write({ ".gitignore": "app.ts\n" });

    await expect(
      port.ignoredIn({
        ...repo(),
        commit,
        paths: ["node_modules/a/b.js", "app.ts", "deep/node_modules/c.js"],
      }),
    ).resolves.toEqual(["node_modules/a/b.js", "deep/node_modules/c.js"]);
    await expect(
      port.ignoredIn({ ...repo(), commit, paths: ["app.ts"] }),
    ).resolves.toEqual([]);
  });

  it("tells a lock that stays, not one that goes, and clears the one a killed git left", async () => {
    const lock = resolve(
      root,
      git(root, "rev-parse", "--git-path", "index.lock"),
    );
    await writeFile(lock, "");
    setTimeout(() => void rm(lock), 200);
    await expect(port.operation(repo())).resolves.toBeNull();

    await writeFile(lock, "");
    await expect(port.operation(repo())).resolves.toBe("locked");
    await expect(
      port.clearLocks({ ...repo(), since: new Date(Date.now() - 60_000) }),
    ).resolves.toBe(true);
    await expect(port.operation(repo())).resolves.toBeNull();
  });

  it("lists the refs under a prefix with their commit", async () => {
    await write({ "app.ts": "staged\n" });
    git(root, "add", "app.ts");
    const taken = await checkpoint();
    for (const ref of [
      "refs/verdikt/checkpoints/t/r1/0",
      "refs/verdikt/checkpoints/t2/r1/0",
    ]) {
      await commits.setRef({ ...repo(), ref, commit: taken.commit });
    }

    const listed = await port.refsUnder({
      ...repo(),
      prefix: "refs/verdikt/checkpoints/t/",
    });
    expect(listed.map(({ ref, commit }) => [ref, commit])).toEqual([
      ["refs/verdikt/checkpoints/t/r1/0", taken.commit],
    ]);
    expect(Number.isNaN(listed[0]?.at.getTime())).toBe(false);
  });
});
