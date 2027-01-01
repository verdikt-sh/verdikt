import { spawnSync } from "node:child_process";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { pathSearchOf } from "@repo/core/test-utils/device-storage-testing";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  bootTaskCreation,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";

const ENV = {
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
  const result = spawnSync("git", args, { cwd, env: ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return result.stdout.toString("utf8");
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

function named(name: string): (path: string) => boolean {
  return (path) => path.split("/").includes(name);
}

function always(): Promise<boolean> {
  return Promise.resolve(true);
}

describe("the files git ignores in a worktree", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let worktrees: WorktreeService;
  let top: string;
  let root: string;
  let path: string;

  async function write(name: string, text = "text"): Promise<void> {
    await mkdir(dirname(join(path, name)), { recursive: true });
    await writeFile(join(path, name), text);
  }

  function has(name: string): Promise<boolean> {
    return exists(join(path, name));
  }

  async function missingOf(names: readonly string[]): Promise<string[]> {
    const missing: string[] = [];
    for (const name of names) {
      if (!(await has(name))) {
        missing.push(name);
      }
    }
    return missing;
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-ignored-")));
    root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "config", "user.name", "Ada Lovelace");
    await writeFile(
      join(root, ".gitignore"),
      "node_modules/\nbuild/\n*.log\n.env\nlinked\nrefs/\n",
    );
    await mkdir(join(root, "dist"));
    await writeFile(join(root, "dist", "tracked.js"), "tracked");
    await mkdir(join(root, "vendor", "node_modules"), { recursive: true });
    await writeFile(join(root, "vendor", "node_modules", "kept.js"), "tracked");
    git(root, "add", "--force", ".");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      overrides: realGitAndDisk({
        processes: processes.service,
        path: ENV.PATH,
        keptDocuments: join(top, "archived-documents"),
      }),
    });
    worktrees = bed.module.get(WorktreeService);
    const view = await worktrees.create(
      {
        taskId: TASK,
        repoId: await bed.seedRepo(root),
        repoRoot: root,
        repoName: "platform",
        title: "Fix the login",
        prompt: "Fix the login",
      },
      () => Promise.resolve(),
    );
    if (view.path === null) {
      throw new Error("the worktree was not made");
    }
    ({ path } = view);
  });

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(path, { recursive: true, force: true });
    await rm(top, { recursive: true, force: true });
  });

  async function found(pattern: string, isHeldInside = false) {
    const matched = await worktrees.ignored.matching({
      taskId: TASK,
      searches: [pathSearchOf(pattern)],
      sizes: new Map(),
      isHeldInside,
    });
    const own = matched?.get(pattern);
    return {
      paths: (own?.files ?? []).map(({ path: name }) => name).toSorted(),
      notIgnored: own?.notIgnored,
    };
  }

  function removePath(name: string, isAsked = always): Promise<boolean> {
    return worktrees.ignored.removePath({ taskId: TASK, path: name, isAsked });
  }

  it("removes one ignored path by its name, and no other of the same name nor one git does not ignore", async () => {
    await write("node_modules/a.js");
    await write("web/node_modules/b.js");
    await write("notes.md");

    await expect(removePath("notes.md")).resolves.toBe(false);
    await expect(removePath("../platform/.gitignore")).resolves.toBe(false);
    await expect(
      removePath("node_modules", () => Promise.resolve(false)),
    ).resolves.toBe(false);
    await expect(missingOf(["node_modules/a.js", "notes.md"])).resolves.toEqual(
      [],
    );
    await expect(removePath("node_modules")).resolves.toBe(true);

    await expect(
      missingOf(["node_modules", "web/node_modules/b.js", "notes.md"]),
    ).resolves.toEqual(["node_modules"]);
  });

  it("removes what git ignores, and keeps a tracked and a new file of the same name", async () => {
    await write("node_modules/a.js", "12345");
    await write("apps/web/node_modules/b.js", "123");
    await write("vendor/node_modules/new.js");
    await write("build/dist/out.js");
    await write("web/dist/new.js");

    await expect(found("node_modules")).resolves.toEqual({
      paths: [
        "apps/web/node_modules",
        "node_modules",
        "vendor/node_modules/new.js",
      ],
      notIgnored: 1,
    });
    await worktrees.ignored.remove({
      taskId: TASK,
      matches: (one) => named("node_modules")(one) || named("dist")(one),
      isAsked: always,
    });

    expect(await has("node_modules")).toBe(false);
    expect(await has("apps/web/node_modules")).toBe(false);
    expect(await has("build/dist")).toBe(false);
    expect(await has("vendor/node_modules/kept.js")).toBe(true);
    expect(await has("dist/tracked.js")).toBe(true);
    expect(await has("web/dist/new.js")).toBe(true);
    expect(git(path, "status", "--porcelain")).toContain("?? web/");
  });

  it("never touches a repository, a submodule or a folder of Verdikt inside", async () => {
    const other = join(top, "other");
    git(top, "init", "--quiet", "--initial-branch=main", other);
    await writeFile(join(other, "file.txt"), "text");
    git(other, "add", ".");
    git(other, "commit", "--quiet", "-m", "first");
    git(
      path,
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "add",
      other,
      "sub",
    );
    git(path, "clone", "--quiet", other, "refs/clone");
    git(path, "clone", "--quiet", other, "nested");
    await write("sub/build/out.js");
    await write("nested/build/out.js");

    const removed = await worktrees.ignored.remove({
      taskId: TASK,
      matches: () => true,
      isAsked: always,
    });

    expect(removed).toEqual({ bytes: 0, count: 0 });
    await expect(
      missingOf([
        "sub/file.txt",
        "sub/build/out.js",
        "refs/clone/file.txt",
        "nested/file.txt",
        "nested/build/out.js",
        ".git",
        ".verdikt",
      ]),
    ).resolves.toEqual([]);
  });

  it("removes a link as a link, and leaves what it points to", async () => {
    await mkdir(join(top, "outside"));
    await writeFile(join(top, "outside", "mine.txt"), "mine");
    await symlink(join(top, "outside"), join(path, "linked"));

    await expect(
      worktrees.ignored.remove({
        taskId: TASK,
        matches: named("linked"),
        isAsked: always,
      }),
    ).resolves.toMatchObject({ count: 1 });

    expect(await has("linked")).toBe(false);
    expect(await readFile(join(top, "outside", "mine.txt"), "utf8")).toBe(
      "mine",
    );
  });

  it("handles names with a newline, an accent, a glob or a leading dash", async () => {
    const names = ["a\nb.log", "été.log", "*.log", "-rf.log", ":(top)x.log"];
    for (const name of names) {
      await write(name, "x");
    }
    await write("kept.txt");

    await expect(
      worktrees.ignored.remove({
        taskId: TASK,
        matches: (one) => one.endsWith(".log"),
        isAsked: always,
      }),
    ).resolves.toEqual({ bytes: names.length, count: names.length });
    expect(await has("kept.txt")).toBe(true);
  });

  it("puts everything back when it is no longer asked for in between", async () => {
    await write("node_modules/a.js");
    const answers = [true, false];

    await expect(
      worktrees.ignored.remove({
        taskId: TASK,
        matches: named("node_modules"),
        isAsked: () => Promise.resolve(answers.shift() ?? false),
      }),
    ).resolves.toEqual({ bytes: 0, count: 0 });
    expect(await has("node_modules/a.js")).toBe(true);
  });

  it("puts everything back when it cannot tell whether it is still asked for", async () => {
    await write("node_modules/a.js");
    await write(".env");
    let asked = 0;

    await worktrees.ignored.remove({
      taskId: TASK,
      matches: () => true,
      isAsked: () => {
        asked += 1;
        return asked === 1
          ? Promise.resolve(true)
          : Promise.reject(new Error("the database is busy"));
      },
    });

    expect(asked).toBe(2);
    await expect(missingOf(["node_modules/a.js", ".env"])).resolves.toEqual([]);
  });

  it("keeps a tracked file whose accent the index writes in two parts", async () => {
    const decomposed = "cafe\u0301.log";
    await write(decomposed);
    const blob = git(path, "hash-object", "-w", decomposed).trim();
    git(
      path,
      "-c",
      "core.precomposeunicode=false",
      "update-index",
      "--add",
      "--cacheinfo",
      `100644,${blob},${decomposed}`,
    );
    git(path, "config", "core.precomposeunicode", "true");

    await worktrees.ignored.remove({
      taskId: TASK,
      matches: (one) => one.endsWith(".log"),
      isAsked: always,
    });

    expect(await has(decomposed)).toBe(true);
  });

  it("keeps a path git began to track after it was found", async () => {
    await write("node_modules/a.js");

    await worktrees.ignored.remove({
      taskId: TASK,
      matches: (one) => {
        git(path, "add", "--force", "node_modules/a.js");
        return named("node_modules")(one);
      },
      isAsked: always,
    });

    expect(await has("node_modules/a.js")).toBe(true);
  });

  it("knows nothing of a task without a worktree of its own", async () => {
    await expect(
      worktrees.ignored.matching({
        taskId: "0190a3c2-7b1e-7c00-8000-000000000009",
        searches: [],
        sizes: new Map(),
        isHeldInside: false,
      }),
    ).resolves.toBeNull();
  });

  it("gives a match the size already held, and measures only the others", async () => {
    await write("node_modules/a.js", "12345");
    await write("build/node_modules/b.js", "123");

    const matched = await worktrees.ignored.matching({
      taskId: TASK,
      searches: [pathSearchOf("node_modules")],
      sizes: new Map([["node_modules", 42]]),
      isHeldInside: false,
    });

    const files = matched?.get("node_modules")?.files ?? [];
    expect(files.map(({ path: name }) => name)).toEqual([
      "node_modules",
      "build/node_modules",
    ]);
    expect(files[0]?.bytes).toBe(42);
    expect(files[1]?.bytes).toBeGreaterThan(0);
  });

  it("finds by name what a walk of every folder finds, and what neither may remove", async () => {
    const segment = fc.constantFrom(
      "node_modules",
      "build",
      "dist",
      "é",
      "a b",
      "[x]",
      ".git",
      "HEAD",
      "objects",
      "refs",
    );
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(
          fc
            .tuple(fc.array(segment, { maxLength: 3 }), fc.nat(5))
            .map(([folders, name]) =>
              ["node_modules", ...folders, `${String(name)}.map`].join("/"),
            ),
          { minLength: 1, maxLength: 8 },
        ),
        fc.constantFrom(
          "node_modules",
          "dist",
          "é",
          "[x]",
          "*.map",
          "a ?",
          "node_modules/*",
          "**/build/**/*/?",
        ),
        async (files, asked) => {
          await rm(join(path, "node_modules"), {
            recursive: true,
            force: true,
          });
          for (const name of files) {
            await write(name);
          }

          await expect(found(asked)).resolves.toEqual(await found(asked, true));
        },
      ),
      { numRuns: 40 },
    );
  });

  it("keeps every tracked, new and protected file, whatever is there and asked for", async () => {
    const segment = fc.constantFrom(
      "node_modules",
      "build",
      "src",
      "Build",
      "dist",
      "refs",
      "é",
      "a b",
    );
    const leaf = fc.constantFrom("x.log", ".env", "a.txt", "X.LOG", "\n");
    const file = fc
      .tuple(fc.array(segment, { maxLength: 3 }), leaf)
      .map(([folders, name]) => ["work", ...folders, name].join("/"));
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          files: fc.uniqueArray(file, {
            minLength: 1,
            maxLength: 10,
            selector: (one) => one.toLowerCase(),
          }),
          tracked: fc.uniqueArray(fc.nat(9), { maxLength: 3 }),
          asked: fc.oneof(segment, leaf),
        }),
        async ({ files, tracked, asked }) => {
          await rm(join(path, "work"), { recursive: true, force: true });
          git(path, "reset", "--quiet");
          for (const name of files) {
            await write(name);
          }
          for (const index of tracked) {
            const name = files[index];
            if (name !== undefined) {
              git(path, "--literal-pathspecs", "add", "--force", "--", name);
            }
          }
          const seen = git(
            path,
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
          )
            .split("\0")
            .filter((name) => name !== "");

          const onDisk = await readdir(join(path, "work"), { recursive: true });

          await worktrees.ignored.remove({
            taskId: TASK,
            matches: named(asked),
            isAsked: always,
          });

          const asksFor = files.filter(
            (name) =>
              !seen.includes(name) &&
              onDisk.includes(name.slice("work/".length)) &&
              name.split("/").includes(asked),
          );
          await expect(missingOf(seen)).resolves.toEqual([]);
          await expect(missingOf(asksFor)).resolves.toEqual(asksFor);
        },
      ),
      { numRuns: 25 },
    );
  });
});
