import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { CoreCheckpointModule } from "@repo/core/modules/checkpoint/checkpoint.module";
import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import {
  CODE_FILE_MAX_BYTES,
  CODE_FILE_MAX_LINES,
} from "@repo/core/modules/checkpoint/services/code-file/code-file.service";
import { GitService } from "@repo/core/modules/git/git.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  bootTaskCreation,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000019";
const RUN_ID = "0190a3c2-7b1e-7c00-8000-000000000192";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000193";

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

const RUNS = { taskId: TASK_ID, runs: ["r1", "r2"] };

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync("git", args, { cwd, env: ENV });
  if (ran.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(ran.stderr)}`);
  }
  return String(ran.stdout).trimEnd();
}

describe("the code of the runs of a task, on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let top: string;
  let repo: string;
  let root: string;
  let folder: string;
  let branch: string;
  let checkpoints: CheckpointService;

  async function write(
    files: Record<string, string | Uint8Array>,
    into = root,
  ): Promise<void> {
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(into, path)), { recursive: true });
      await writeFile(join(into, path), content);
    }
  }

  async function everything() {
    const entries = await readdir(root, {
      recursive: true,
      withFileTypes: true,
    });
    const files = entries
      .filter((entry) => entry.isFile() && entry.name !== ".git")
      .map((entry) => join(entry.parentPath, entry.name))
      .toSorted();
    const index = git(
      root,
      "rev-parse",
      "--path-format=absolute",
      "--git-path",
      "index",
    );
    return {
      files: await Promise.all(
        files.map(async (path) => [path, await readFile(path, "hex")]),
      ),
      head: git(root, "symbolic-ref", "HEAD"),
      index: await readFile(index, "hex"),
      refs: git(root, "for-each-ref"),
      status: git(root, "status", "--porcelain=v1", "--untracked-files=all"),
    };
  }

  function fileOf(range: { from: string; to: string }, path: string) {
    const { from, to } = range;
    return checkpoints.fileOf({ taskId: TASK_ID, from, to, path });
  }

  async function read(runKey: string, against: string | null = null) {
    const code = await checkpoints.codeOf({ ...RUNS, runKey, against });
    if (code === null) throw new Error(`no code for ${runKey}`);
    return code;
  }

  async function firstRunThenSecond(): Promise<void> {
    await checkpoints.takeBefore({ taskId: TASK_ID, runKey: "r1", seq: 0 });
    await write({
      "src/plan.ts": "planned\n",
      [`${folder}/plan.md`]: "the plan\n",
    });
    git(root, "add", "src/plan.ts");
    git(root, "commit", "--quiet", "-m", "plan");
    await checkpoints.takeBefore({ taskId: TASK_ID, runKey: "r1", seq: 1 });
    await write({
      "src/build.ts": "build of run 1\n",
      [`${folder}/report.md`]: "the report\n",
    });
    git(root, "add", "src/build.ts");
    git(root, "commit", "--quiet", "-m", "build");
    await write({
      "app.ts": "start\nby hand\n",
      "src/été à la mer/notes finales.txt": "mine\n",
      "logo.bin": new Uint8Array([1, 0, 2]),
    });
    await rm(join(root, "gone.txt"));
    await rename(join(root, "old name.txt"), join(root, "new name.txt"));
    await checkpoints.goBack({
      taskId: TASK_ID,
      runId: RUN_ID,
      runKey: "r2",
      number: 2,
      earlier: ["r1"],
      at: { taskId: TASK_ID, runKey: "r1", seq: 1 },
      carried: [],
    });
    await checkpoints.settle(TASK_ID);
    await checkpoints.takeBefore({ taskId: TASK_ID, runKey: "r2", seq: 1 });
    await write({
      "src/build.ts": "better build of run 2\n",
      "loose.ts": "loose\n",
    });
    git(root, "add", "src/build.ts");
    git(root, "commit", "--quiet", "-m", "build again");
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-run-code-")));
    repo = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", repo);
    await write(
      {
        "app.ts": "start\n",
        "gone.txt": "going\n",
        "old name.txt": "moving\n",
        ".gitignore": ".env\n",
      },
      repo,
    );
    git(repo, "add", "--all");
    git(repo, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      imports: [CoreCheckpointModule],
      overrides: realGitAndDisk({
        processes: processes.service,
        path: ENV.PATH,
        keptDocuments: join(top, "archived-documents"),
        env: ENV,
      }),
    });
    const repoId = await bed.seedRepo(repo);
    const worktrees = bed.module.get(WorktreeService);
    const view = await worktrees.create(
      {
        taskId: TASK_ID,
        repoId,
        repoRoot: repo,
        repoName: "platform",
        title: "Ship",
        prompt: "Ship",
      },
      () => Promise.resolve(),
    );
    root = view.path ?? "";
    folder = (await worktrees.taskFolderOf(TASK_ID)) ?? "";
    branch = git(root, "symbolic-ref", "--short", "HEAD");
    checkpoints = bed.module.get(CheckpointService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  it("asks git the same few questions to list two runs or nine", async () => {
    await firstRunThenSecond();
    const nine = Array.from({ length: 9 }, (_, at) => `r${String(at + 1)}`);
    const asked = vi.spyOn(processes.service, "run");
    await checkpoints.codesOf(RUNS);
    const forTwo = asked.mock.calls.length;
    asked.mockClear();

    await expect(
      checkpoints.codesOf({ taskId: TASK_ID, runs: nine }),
    ).resolves.toHaveLength(9);

    expect(asked).toHaveBeenCalledTimes(forTwo);
    expect(forTwo).toBeLessThanOrEqual(3);
  });

  it("tells the branch of each run and where its code is", async () => {
    await firstRunThenSecond();

    await expect(checkpoints.codesOf(RUNS)).resolves.toEqual([
      { runKey: "r1", branch, source: "checkpoint" },
      { runKey: "r2", branch: `${branch}-run-2`, source: "worktree" },
    ]);
  });

  it("counts the files of each run since the start of the task, the documents apart", async () => {
    await firstRunThenSecond();
    git(repo, "commit", "--quiet", "--allow-empty", "-m", "main goes on");

    await expect(checkpoints.countsOf(RUNS)).resolves.toEqual([
      {
        runKey: "r1",
        files: 8,
        added: 5,
        removed: 2,
        uncommitted: 6,
        documents: 3,
      },
      {
        runKey: "r2",
        files: 3,
        added: 3,
        removed: 0,
        uncommitted: 1,
        documents: 2,
      },
    ]);
  });

  it("counts and lists the same files not committed, a commit undone by hand included", async () => {
    await checkpoints.takeBefore({ taskId: TASK_ID, runKey: "r1", seq: 0 });
    await write({ "app.ts": "changed\n" });
    git(root, "commit", "--quiet", "--all", "-m", "change");
    await write({ "app.ts": "start\n" });

    const code = await read("r1");
    const [counts] = await checkpoints.countsOf(RUNS);

    expect(code.files).toEqual([]);
    expect(counts).toMatchObject({ files: 0, uncommitted: 0 });
  });

  it("reads from the default branch once the branch the task started from is gone", async () => {
    git(repo, "update-ref", "refs/remotes/origin/main", "main");
    git(
      repo,
      "symbolic-ref",
      "refs/remotes/origin/HEAD",
      "refs/remotes/origin/main",
    );
    vi.spyOn(bed.module.get(WorktreeService), "startOf").mockResolvedValue({
      startRef: "refs/heads/gone",
      repoId: null,
    });
    await write({ "early.ts": "early\n" });
    git(root, "add", "early.ts");
    git(root, "commit", "--quiet", "-m", "before the first run");
    await checkpoints.takeBefore({ taskId: TASK_ID, runKey: "r1", seq: 0 });

    const code = await read("r1");

    expect(code.files.map(({ path }) => path)).toEqual(["early.ts"]);
  });

  it("reads every file of a run left, the ones not committed included", async () => {
    await firstRunThenSecond();

    const code = await read("r1");

    expect(
      code.files
        .map(({ path, change, committed }) => [path, change, committed])
        .toSorted(([one], [other]) => (String(one) < String(other) ? -1 : 1)),
    ).toEqual([
      ["app.ts", "modified", false],
      ["gone.txt", "deleted", false],
      ["logo.bin", "added", false],
      ["new name.txt", "added", false],
      ["old name.txt", "deleted", false],
      ["src/build.ts", "added", true],
      ["src/plan.ts", "added", true],
      ["src/été à la mer/notes finales.txt", "added", false],
    ]);
    await expect(
      fileOf(code, "src/été à la mer/notes finales.txt"),
    ).resolves.toEqual({ kind: "text", before: "", after: "mine\n" });
    await expect(fileOf(code, "gone.txt")).resolves.toEqual({
      kind: "text",
      before: "going\n",
      after: "",
    });
    await expect(fileOf(code, "logo.bin")).resolves.toEqual({
      kind: "binary",
    });
    await expect(fileOf(code, "nowhere.txt")).resolves.toBeNull();
  });

  it("finds each document of a run left on the disk, unless it changed there since", async () => {
    await firstRunThenSecond();

    expect((await read("r1")).documents).toEqual([
      expect.objectContaining({
        name: "plan.md",
        onDisk: `${folder}/plan.md`,
      }),
      expect.objectContaining({
        name: "report.md",
        onDisk: `${folder}/variants/_run@r1/report.md`,
      }),
      expect.objectContaining({ name: "task.md" }),
    ]);

    await write({ [`${folder}/plan.md`]: "the plan of run 2\n" });

    const left = await read("r1");
    expect(left.documents[0]).toEqual({
      name: "plan.md",
      path: `${folder}/plan.md`,
      onDisk: null,
    });
    await expect(fileOf(left, `${folder}/plan.md`)).resolves.toEqual({
      kind: "text",
      before: "",
      after: "the plan\n",
    });
    expect((await read("r2")).documents.map(({ name }) => name)).toEqual([
      "plan.md",
      "task.md",
    ]);
  });

  it("compares two runs, and a run with the worktree as it is now", async () => {
    await firstRunThenSecond();

    const code = await read("r2", "r1");

    expect(
      code.files.map(({ path, change, committed }) => [
        path,
        change,
        committed,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["src/build.ts", "modified", true],
        ["loose.ts", "added", false],
        ["src/été à la mer/notes finales.txt", "deleted", null],
      ]),
    );
    expect(code.files.map(({ path }) => path)).not.toContain("src/plan.ts");
    await expect(fileOf(code, "src/build.ts")).resolves.toEqual({
      kind: "text",
      before: "build of run 1\n",
      after: "better build of run 2\n",
    });

    await write({ "loose.ts": "typed since\n" });
    await expect(
      fileOf(await read("r2", "r1"), "loose.ts"),
    ).resolves.toMatchObject({ after: "typed since\n" });
  });

  it("says a deletion is committed only when the run made it", async () => {
    await firstRunThenSecond();
    git(root, "rm", "--quiet", "--cached", "app.ts");
    git(root, "commit", "--quiet", "-m", "app.ts goes");
    await rm(join(root, "app.ts"));

    const code = await read("r2", "r1");

    expect(code.files).toContainEqual(
      expect.objectContaining({
        path: "app.ts",
        change: "deleted",
        committed: true,
      }),
    );
  });

  it("reads the worktree, not the older checkpoint, of a run gone back to", async () => {
    await firstRunThenSecond();
    await checkpoints.workOn({ ...RUNS, runKey: "r1" });
    await checkpoints.settle(TASK_ID);
    await write({ "back.ts": "typed since\n" });

    const code = await read("r1");

    expect(code.files.map(({ path }) => path)).toContain("back.ts");
    await expect(checkpoints.codesOf(RUNS)).resolves.toMatchObject([
      { runKey: "r1", source: "worktree" },
      { runKey: "r2", source: "checkpoint" },
    ]);
  });

  it("writes nothing in the worktree, its index, a branch or a ref", async () => {
    await firstRunThenSecond();
    await write({ "app.ts": "start\nstaged\n" });
    git(root, "add", "app.ts");
    await write({ "app.ts": "start\nstaged, then changed\n" });
    const before = await everything();

    await checkpoints.codesOf(RUNS);
    await checkpoints.countsOf(RUNS);
    for (const code of [
      await read("r1"),
      await read("r2"),
      await read("r1", "r2"),
      await read("r2", "r1"),
    ]) {
      for (const { path } of code.files) await fileOf(code, path);
    }

    expect(await everything()).toEqual(before);
  });

  it("tells a file too large, too long, or with no content of its own", async () => {
    await checkpoints.takeBefore({ taskId: TASK_ID, runKey: "r1", seq: 0 });
    await write({
      "huge.txt": "a".repeat(CODE_FILE_MAX_BYTES + 1),
      "long.txt": "\n".repeat(CODE_FILE_MAX_LINES + 1),
      "enormous.txt": "b".repeat(70 * 1024 * 1024),
    });
    await symlink("app.ts", join(root, "link.ts"));

    const code = await read("r1");

    await expect(fileOf(code, "huge.txt")).resolves.toEqual({ kind: "large" });
    await expect(fileOf(code, "long.txt")).resolves.toEqual({ kind: "large" });
    await expect(fileOf(code, "enormous.txt")).resolves.toEqual({
      kind: "large",
    });
    await expect(fileOf(code, "link.ts")).resolves.toEqual({
      kind: "no-content",
    });
  });

  it("says a run from before the checkpoints has no code, and still reads the one in the worktree", async () => {
    await write({ "loose.ts": "loose\n" });

    await expect(checkpoints.codesOf(RUNS)).resolves.toEqual([
      { runKey: "r1", branch: null, source: null },
      { runKey: "r2", branch, source: "worktree" },
    ]);
    await expect(
      checkpoints.codeOf({ ...RUNS, runKey: "r1", against: null }),
    ).resolves.toBeNull();
    expect(await checkpoints.countsOf(RUNS)).toEqual([
      expect.objectContaining({ runKey: "r2", files: 1, uncommitted: 1 }),
    ]);
  });

  it("answers nothing for a task that owns no worktree", async () => {
    const runs = { taskId: OTHER_TASK, runs: ["r1"] };

    await expect(checkpoints.codesOf(runs)).resolves.toBeNull();
    await expect(checkpoints.countsOf(runs)).resolves.toEqual([]);
  });

  it("reads again only the worktree at the next visit", async () => {
    await firstRunThenSecond();
    const [left] = await checkpoints.countsOf(RUNS);
    await write({ "typed.ts": "typed since\n" });
    const compared = vi.spyOn(bed.module.get(GitService), "changesBetween");

    await expect(checkpoints.countsOf(RUNS)).resolves.toEqual([
      left,
      expect.objectContaining({ runKey: "r2", files: 4, uncommitted: 2 }),
    ]);

    expect(compared).toHaveBeenCalledTimes(2);
  });

  it("compares nothing again while no file of the worktree moved, even once one is staged", async () => {
    await firstRunThenSecond();
    const counts = await checkpoints.countsOf(RUNS);
    git(root, "add", "loose.ts");
    const compared = vi.spyOn(bed.module.get(GitService), "changesBetween");

    await expect(checkpoints.countsOf(RUNS)).resolves.toEqual(counts);

    expect(compared).not.toHaveBeenCalled();
  });

  it("counts again what is not committed once the same files are committed", async () => {
    await firstRunThenSecond();
    await expect(checkpoints.countsOf(RUNS)).resolves.toMatchObject([
      {},
      { files: 3, uncommitted: 1 },
    ]);

    git(root, "add", "loose.ts");
    git(root, "commit", "--quiet", "-m", "loose");

    await expect(checkpoints.countsOf(RUNS)).resolves.toMatchObject([
      {},
      { files: 3, uncommitted: 0 },
    ]);
  });

  it("reads the worktree twice at most for many counts asked at once, the last one with what was written since", async () => {
    await firstRunThenSecond();
    const taken = vi.spyOn(bed.module.get(GitService), "checkpoint");
    const first = checkpoints.countsOf(RUNS);
    await vi.waitFor(() => {
      expect(taken).toHaveBeenCalledTimes(1);
    });
    await write({ "typed.ts": "typed since\n" });

    const later = await Promise.all(
      Array.from({ length: 8 }, () => checkpoints.countsOf(RUNS)),
    );
    await first;

    expect(taken).toHaveBeenCalledTimes(2);
    for (const counts of later) {
      expect(counts).toMatchObject([{}, { runKey: "r2", files: 4 }]);
    }
  });

  it("counts again after a count that failed", async () => {
    await firstRunThenSecond();
    vi.spyOn(bed.module.get(GitService), "refsUnder").mockRejectedValueOnce(
      new Error("git is gone"),
    );

    await expect(checkpoints.countsOf(RUNS)).rejects.toThrow("git is gone");

    await expect(checkpoints.countsOf(RUNS)).resolves.toHaveLength(2);
  });
});
