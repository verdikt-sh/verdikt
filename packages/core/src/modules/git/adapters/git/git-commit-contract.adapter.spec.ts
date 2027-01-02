import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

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

interface World {
  port: GitPort;
  repository: (files: Record<string, string>) => Promise<GitRepositoryInput>;
  write: (root: string, files: Record<string, string>) => Promise<void>;
  remove: (root: string, path: string) => Promise<void>;
  read: (root: string, path: string) => Promise<string | null>;
  commitByUser: (root: string) => Promise<void>;
  staged: (root: string) => string[];
  refs: (root: string) => string[];
  plainFolder: () => Promise<string>;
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

function linesOf(output: string): string[] {
  return output.split("\n").filter((line) => line !== "");
}

async function written(
  root: string,
  files: Record<string, string>,
): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
}

async function onDisk(): Promise<World> {
  const top = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-git-commit-")),
  );
  const bed = await bootRealProcessService();
  let count = 0;
  const port = new CliGitAdapter({
    processes: bed.service,
    shell: {
      whenUsable: () => Promise.resolve(),
      earlyEnvironment: () => null,
      agentEnvironment: (extra: Record<string, string>) => ({
        PATH: SETUP_ENV.PATH,
        HOME: top,
        ...extra,
      }),
    },
    logger: new FakeLoggerAdapter(),
    needsDeveloperTools: false,
  });
  return {
    port,
    repository: async (files) => {
      count += 1;
      const root = join(top, `repo-${String(count)}`);
      await mkdir(root, { recursive: true });
      git(root, "init", "--quiet", "--initial-branch=main");
      await written(root, files);
      git(root, "add", "--all");
      git(root, "commit", "--quiet", "--allow-empty", "-m", "first");
      return { git: (await port.locate(SETUP_ENV.PATH)) ?? "git", root };
    },
    write: written,
    remove: (root, path) => rm(join(root, path), { force: true }),
    read: async (root, path) => {
      try {
        return await readFile(join(root, path), "utf8");
      } catch {
        return null;
      }
    },
    commitByUser: (root) => {
      git(root, "add", "--all");
      git(root, "commit", "--quiet", "-m", "by the user");
      return Promise.resolve();
    },
    staged: (root) => linesOf(git(root, "diff", "--cached", "--name-only")),
    refs: (root) =>
      linesOf(git(root, "for-each-ref", "--format=%(refname)", "refs/verdikt")),
    plainFolder: async () => {
      const folder = join(top, "plain");
      await mkdir(folder, { recursive: true });
      return folder;
    },
    close: async () => {
      await bed.close();
      await rm(top, { recursive: true, force: true });
    },
  };
}

function inMemory(): Promise<World> {
  const port = new FakeGitAdapter();
  let count = 0;
  return Promise.resolve({
    port,
    repository: (files) => {
      count += 1;
      const root = `/fake/repo-${String(count)}`;
      port.addRepository({ root });
      for (const [path, text] of Object.entries(files)) {
        port.filesOf(root).set(path, text);
      }
      port.commitWorktree(root);
      return Promise.resolve({ git: FAKE_GIT, root });
    },
    write: (root, files) => {
      for (const [path, text] of Object.entries(files)) {
        port.filesOf(root).set(path, text);
      }
      return Promise.resolve();
    },
    remove: (root, path) => {
      port.filesOf(root).delete(path);
      return Promise.resolve();
    },
    read: (root, path) => Promise.resolve(port.filesOf(root).get(path) ?? null),
    commitByUser: (root) => {
      port.commitWorktree(root);
      return Promise.resolve();
    },
    staged: () => [],
    refs: (root) => port.refsOf(root),
    plainFolder: () => Promise.resolve("/fake/plain"),
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "CliGitAdapter", create: onDisk },
  { name: "FakeGitAdapter", create: inMemory },
])(
  "$name keeps the git port's contract on snapshots and refs",
  ({ create }) => {
    let world: World;

    afterEach(async () => {
      await world.close();
    });

    async function repository(
      files: Record<string, string> = {},
    ): Promise<GitRepositoryInput> {
      world = await create();
      return world.repository(files);
    }

    async function snapshotOf(repo: GitRepositoryInput): Promise<string> {
      const parent = (await world.port.head(repo)) ?? "";
      const commit = await world.port.snapshot({
        ...repo,
        parent,
        message: "verdikt snapshot",
      });
      if (commit === null) {
        throw new Error("no snapshot");
      }
      return commit;
    }

    it("snapshots tracked and untracked files, not ignored ones, without moving HEAD or the index", async () => {
      const repo = await repository({
        "kept.txt": "kept\n",
        ".gitignore": "*.log\n",
        ".verdikt/runs/.gitignore": "*\n",
      });
      const head = await world.port.head(repo);
      await world.write(repo.root, { "kept.txt": "changed\n" });
      await world.write(repo.root, { "new.txt": "new\n" });
      await world.write(repo.root, { "noise.log": "noise\n" });
      await world.write(repo.root, {
        ".verdikt/runs/r1/try/start/plan.md": "p\n",
      });

      const start = await snapshotOf(repo);

      expect(await world.port.head(repo)).toBe(head);
      expect(world.staged(repo.root)).toEqual([]);
      expect(
        await world.port.changesBetween({
          ...repo,
          from: head ?? "",
          to: start,
        }),
      ).toEqual([
        { path: "kept.txt", change: "modified", added: 1, removed: 1 },
        { path: "new.txt", change: "added", added: 1, removed: 0 },
      ]);
    });

    it("snapshots the same files when it starts from the index of the worktree, and leaves that index as it was", async () => {
      const repo = await repository({
        "same.txt": "same\n",
        "changed.txt": "one\n",
        "gone.txt": "x\n",
        ".gitignore": "*.log\n",
      });
      const head = (await world.port.head(repo)) ?? "";
      await world.write(repo.root, { "changed.txt": "two\n" });
      await world.write(repo.root, { "new.txt": "new\n" });
      await world.write(repo.root, { "noise.log": "noise\n" });
      await world.remove(repo.root, "gone.txt");

      const commit = await world.port.snapshot({
        ...repo,
        parent: head,
        message: "verdikt snapshot",
        whole: { ignored: [] },
        fromIndex: true,
      });

      expect(world.staged(repo.root)).toEqual([]);
      expect(
        await world.port.changesBetween({
          ...repo,
          from: head,
          to: commit ?? "",
        }),
      ).toEqual([
        { path: "changed.txt", change: "modified", added: 1, removed: 1 },
        { path: "gone.txt", change: "deleted", added: 0, removed: 1 },
        { path: "new.txt", change: "added", added: 1, removed: 0 },
      ]);
    });

    it("lists what was added, modified and deleted between two commits, with their line counts", async () => {
      const repo = await repository({ "a.txt": "a\nb\n", "gone.txt": "x\n" });
      const start = await snapshotOf(repo);
      await world.write(repo.root, { "a.txt": "a\nb\nc\nd\n" });
      await world.remove(repo.root, "gone.txt");
      await world.write(repo.root, { "src/added.ts": "one\n" });
      const variant = await world.port.snapshot({
        ...repo,
        parent: start,
        message: "verdikt variant",
      });

      expect(
        await world.port.changesBetween({
          ...repo,
          from: start,
          to: variant ?? "",
        }),
      ).toEqual([
        { path: "a.txt", change: "modified", added: 2, removed: 0 },
        { path: "gone.txt", change: "deleted", added: 0, removed: 1 },
        { path: "src/added.ts", change: "added", added: 1, removed: 0 },
      ]);
    });

    it("writes the worktree back to another commit: added files go, modified and deleted ones come back", async () => {
      const repo = await repository({ "a.txt": "a\n", "gone.txt": "x\n" });
      const start = await snapshotOf(repo);
      await world.write(repo.root, { "a.txt": "changed\n" });
      await world.remove(repo.root, "gone.txt");
      await world.write(repo.root, { "src/added.ts": "one\n" });
      const variant = await snapshotOf(repo);

      expect(
        await world.port.writeTree({ ...repo, from: variant, to: start }),
      ).toBe(true);

      expect(await world.read(repo.root, "a.txt")).toBe("a\n");
      expect(await world.read(repo.root, "gone.txt")).toBe("x\n");
      expect(await world.read(repo.root, "src/added.ts")).toBeNull();
      expect(
        await world.port.writeTree({ ...repo, from: start, to: variant }),
      ).toBe(true);
      expect(await world.read(repo.root, "src/added.ts")).toBe("one\n");
    });

    it("reads a name with brackets or a star as that name, never as a pattern", async () => {
      const repo = await repository({ "p[1].md": "a\n", "p1.md": "a\n" });
      const start = await snapshotOf(repo);
      await world.write(repo.root, { "p[1].md": "b\n" });
      const changed = await snapshotOf(repo);
      await world.write(repo.root, { "p1.md": "mine\n" });

      expect(
        await world.port.writeTree({ ...repo, from: changed, to: start }),
      ).toBe(true);
      expect(await world.read(repo.root, "p[1].md")).toBe("a\n");
      expect(await world.read(repo.root, "p1.md")).toBe("mine\n");

      await world.write(repo.root, { "p[1].md": "b\n" });
      expect(
        await world.port.restoreFiles({
          ...repo,
          commit: start,
          paths: ["p[1].md"],
        }),
      ).toBe(true);
      expect(await world.read(repo.root, "p[1].md")).toBe("a\n");
      expect(await world.read(repo.root, "p1.md")).toBe("mine\n");
    });

    it("tells the files that differ from a commit", async () => {
      const repo = await repository({
        "a.txt": "a\n",
        "b.txt": "b\n",
        "gone.txt": "x\n",
      });
      const commit = (await world.port.head(repo)) ?? "";
      await world.write(repo.root, { "a.txt": "changed\n" });
      await world.remove(repo.root, "gone.txt");

      await expect(
        world.port.changedFiles({
          ...repo,
          commit,
          paths: ["a.txt", "b.txt", "gone.txt"],
        }),
      ).resolves.toEqual(new Set(["a.txt", "gone.txt"]));
    });

    it("merges two changes made from one start, and lists the paths both changed apart", async () => {
      const repo = await repository({ "a.txt": "a\n", "b.txt": "b\n" });
      const start = await snapshotOf(repo);
      await world.write(repo.root, { "a.txt": "winner\n" });
      const winner = await snapshotOf(repo);
      await world.port.writeTree({ ...repo, from: winner, to: start });
      await world.write(repo.root, { "b.txt": "since\n" });
      const current = await snapshotOf(repo);

      const merged = await world.port.mergeTrees({
        ...repo,
        base: start,
        ours: current,
        theirs: winner,
      });
      expect(merged.kind).toBe("merged");
      if (merged.kind !== "merged") {
        return;
      }
      expect(
        await world.port.writeTree({ ...repo, from: current, to: merged.tree }),
      ).toBe(true);
      expect(await world.read(repo.root, "a.txt")).toBe("winner\n");
      expect(await world.read(repo.root, "b.txt")).toBe("since\n");

      await world.write(repo.root, { "a.txt": "clash\n" });
      const clashing = await snapshotOf(repo);
      expect(
        await world.port.mergeTrees({
          ...repo,
          base: start,
          ours: clashing,
          theirs: winner,
        }),
      ).toMatchObject({ kind: "conflict", paths: ["a.txt"] });
    });

    it("keeps the tree of a merge in conflict, its files carrying both sides between markers", async () => {
      const repo = await repository({ "a.txt": "a\n", "b.txt": "b\n" });
      const start = await snapshotOf(repo);
      await world.write(repo.root, { "a.txt": "theirs\n" });
      const theirs = await snapshotOf(repo);
      await world.write(repo.root, { "a.txt": "ours\n", "b.txt": "both\n" });
      const ours = await snapshotOf(repo);

      const merge = await world.port.mergeTrees({
        ...repo,
        base: start,
        ours,
        theirs,
      });
      if (merge.kind !== "conflict") {
        throw new Error(`no conflict: ${merge.kind}`);
      }
      const commit = await world.port.commitTree({
        ...repo,
        tree: merge.tree,
        parent: ours,
        message: "conflict",
      });
      const blob = await world.port.treeFile({
        ...repo,
        commit: commit ?? "",
        path: "a.txt",
        maxBytes: 1024,
      });
      const text = new TextDecoder().decode(blob?.bytes ?? new Uint8Array());

      expect(merge.paths).toEqual(["a.txt"]);
      expect(text).toMatch(
        /^<<<<<<< .*\nours\n=======\ntheirs\n>>>>>>> .*\n$/u,
      );
    });

    it("tells the files git wrote markers in from the ones it left without any, and which side still has each", async () => {
      const repo = await repository({
        "text.txt": "a\n",
        "gone.txt": "g\n",
        "kept.txt": "k\n",
        "logo.bin": "l\0\n",
      });
      const start = await snapshotOf(repo);
      await world.write(repo.root, {
        "text.txt": "theirs\n",
        "gone.txt": "theirs\n",
        "logo.bin": "theirs\0\n",
      });
      await world.remove(repo.root, "kept.txt");
      const theirs = await snapshotOf(repo);
      await world.write(repo.root, {
        "text.txt": "ours\n",
        "kept.txt": "ours\n",
        "logo.bin": "ours\0\n",
      });
      await world.remove(repo.root, "gone.txt");
      const ours = await snapshotOf(repo);

      const merge = await world.port.mergeTrees({
        ...repo,
        base: start,
        ours,
        theirs,
      });

      expect(merge.kind === "conflict" ? merge.files : null).toEqual([
        {
          path: "gone.txt",
          name: "gone.txt",
          kind: "deleted",
          ours: false,
          theirs: true,
        },
        {
          path: "kept.txt",
          name: "kept.txt",
          kind: "deleted",
          ours: true,
          theirs: false,
        },
        {
          path: "logo.bin",
          name: "logo.bin",
          kind: "binary",
          ours: true,
          theirs: true,
        },
        {
          path: "text.txt",
          name: "text.txt",
          kind: "content",
          ours: true,
          theirs: true,
        },
      ]);
    });

    it("takes paths of a commit into a tree, one gone there included, and leaves the others and the index", async () => {
      const repo = await repository({ "a.txt": "a\n", "b.txt": "b\n" });
      const start = await snapshotOf(repo);
      await world.write(repo.root, { "a.txt": "mine\n", "c.txt": "c\n" });
      await world.remove(repo.root, "b.txt");
      const mine = await snapshotOf(repo);
      await world.port.writeTree({ ...repo, from: mine, to: start });

      const tree = await world.port.takePaths({
        ...repo,
        tree: start,
        from: mine,
        paths: ["a.txt", "b.txt", "nowhere.txt"],
      });

      expect(
        await world.port.writeTree({ ...repo, from: start, to: tree ?? "" }),
      ).toBe(true);
      expect(await world.read(repo.root, "a.txt")).toBe("mine\n");
      expect(await world.read(repo.root, "b.txt")).toBeNull();
      expect(await world.read(repo.root, "c.txt")).toBeNull();
      expect(world.staged(repo.root)).toEqual([]);
    });

    it("takes a file of a commit under another path, and leaves the one a tree has at its own", async () => {
      const repo = await repository({ "plan.md": "before\n" });
      const start = await snapshotOf(repo);
      await world.write(repo.root, { "plan.md": "after\n" });
      const now = await snapshotOf(repo);

      const tree = await world.port.takePaths({
        ...repo,
        tree: start,
        from: now,
        paths: [],
        renamed: new Map([
          ["plan.md", "aside/plan.md"],
          ["nowhere.md", "aside/nowhere.md"],
        ]),
      });
      await world.port.writeTree({ ...repo, from: now, to: tree ?? "" });

      expect(await world.read(repo.root, "plan.md")).toBe("before\n");
      expect(await world.read(repo.root, "aside/plan.md")).toBe("after\n");
      expect(await world.read(repo.root, "aside/nowhere.md")).toBeNull();
    });

    it("commits a merged tree on a parent without moving HEAD or the index", async () => {
      const repo = await repository({ "a.txt": "a\n", "b.txt": "b\n" });
      const head = await world.port.head(repo);
      const start = await snapshotOf(repo);
      await world.write(repo.root, { "a.txt": "one\n" });
      const one = await snapshotOf(repo);
      await world.port.writeTree({ ...repo, from: one, to: start });
      await world.write(repo.root, { "b.txt": "two\n" });
      const two = await snapshotOf(repo);
      const merge = await world.port.mergeTrees({
        ...repo,
        base: start,
        ours: one,
        theirs: two,
      });
      if (merge.kind !== "merged") {
        throw new Error(`not merged: ${merge.kind}`);
      }

      const commit = await world.port.commitTree({
        ...repo,
        tree: merge.tree,
        parent: one,
        message: "Verdikt merge",
      });

      expect(
        await world.port.commitOf({ ...repo, revision: `${commit ?? ""}^` }),
      ).toBe(one);
      expect(
        (
          await world.port.changesBetween({
            ...repo,
            from: one,
            to: commit ?? "",
          })
        )?.map(({ path }) => path),
      ).toEqual(["b.txt"]);
      expect(await world.port.head(repo)).toBe(head);
      expect(world.staged(repo.root)).toEqual([]);
      expect(await world.read(repo.root, "a.txt")).toBe("a\n");
    });

    it("sets refs, and deletes every ref under a prefix and only those", async () => {
      const repo = await repository({ "a.txt": "a\n" });
      const start = await snapshotOf(repo);
      for (const ref of [
        "refs/verdikt/runs/t1/r1/try/start",
        "refs/verdikt/runs/t1/r1/try/careful",
        "refs/verdikt/runs/t2/r1/try/start",
      ]) {
        expect(await world.port.setRef({ ...repo, ref, commit: start })).toBe(
          true,
        );
      }

      expect(
        await world.port.deleteRefs({
          ...repo,
          prefix: "refs/verdikt/runs/t1/",
        }),
      ).toBe(true);

      expect(world.refs(repo.root)).toEqual([
        "refs/verdikt/runs/t2/r1/try/start",
      ]);
      expect(
        await world.port.deleteRefs({
          ...repo,
          prefix: "refs/verdikt/runs/t9/",
        }),
      ).toBe(true);
    });

    it("reads a file back out of a snapshot", async () => {
      const repo = await repository({ "a.txt": "a\n" });
      await world.write(repo.root, { "src/new.ts": "new\n" });
      const commit = await snapshotOf(repo);

      const blob = await world.port.treeFile({
        ...repo,
        commit,
        path: "src/new.ts",
        maxBytes: 1024,
      });

      expect(blob?.mode).toBe("file");
      expect(new TextDecoder().decode(blob?.bytes ?? new Uint8Array())).toBe(
        "new\n",
      );
    });

    it("deletes one ref by its full name, not a ref whose name only starts like it", async () => {
      const repo = await repository({ "a.txt": "a\n" });
      const start = await snapshotOf(repo);
      const careful = "refs/verdikt/runs/t1/r1/try/careful";
      await world.port.setRef({ ...repo, ref: careful, commit: start });
      await world.port.setRef({ ...repo, ref: `${careful}-2`, commit: start });

      expect(await world.port.deleteRefs({ ...repo, prefix: careful })).toBe(
        true,
      );

      expect(world.refs(repo.root)).toEqual([`${careful}-2`]);
    });

    it("reads the commit a ref names and its parent, and nothing for a ref that is gone", async () => {
      const repo = await repository({ "a.txt": "a\n" });
      const head = (await world.port.head(repo)) ?? "";
      const start = await snapshotOf(repo);
      const ref = "refs/verdikt/runs/t1/r1/try/start";
      await world.port.setRef({ ...repo, ref, commit: start });

      expect(await world.port.commitOf({ ...repo, revision: ref })).toBe(start);
      expect(await world.port.commitOf({ ...repo, revision: `${ref}^` })).toBe(
        head,
      );
      expect(
        await world.port.commitOf({
          ...repo,
          revision: "refs/verdikt/runs/t1/r1/try/careful",
        }),
      ).toBeNull();
    });

    it("puts HEAD back on a commit after the user committed, leaving the files alone", async () => {
      const repo = await repository({ "a.txt": "a\n" });
      const head = (await world.port.head(repo)) ?? "";
      await world.write(repo.root, { "a.txt": "committed\n" });
      await world.commitByUser(repo.root);

      expect(await world.port.resetHead({ ...repo, commit: head })).toBe(true);

      expect(await world.port.head(repo)).toBe(head);
      expect(await world.read(repo.root, "a.txt")).toBe("committed\n");
      expect(world.staged(repo.root)).toEqual([]);
    });

    it("refuses to snapshot or diff in a plain folder", async () => {
      const plain = {
        git: (await repository()).git,
        root: await world.plainFolder(),
      };

      expect(
        await world.port.snapshot({ ...plain, parent: "HEAD", message: "m" }),
      ).toBeNull();
      expect(
        await world.port.changesBetween({ ...plain, from: "a", to: "b" }),
      ).toBeNull();
      expect(
        await world.port.mergeTrees({
          ...plain,
          base: "a",
          ours: "b",
          theirs: "c",
        }),
      ).toEqual({
        kind: "failed",
      });
    });
  },
);
