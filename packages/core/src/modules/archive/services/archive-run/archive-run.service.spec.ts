import { spawnSync } from "node:child_process";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { GitService } from "@repo/core/modules/git/git.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootRealArchives,
  type RealArchiveBed,
} from "@repo/core/test-utils/archive-run-testing";
import { stopRunOf } from "@repo/core/test-utils/flow-run-testing";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  scriptTaskId,
  seedFlowRun,
} from "@repo/core/test-utils/script-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const TASK = scriptTaskId(1);
const RUN = "0190a3c2-7b1e-7c00-8000-0000000000a1";
const SLUG = "fix-the-login";
const OUTSIDE = "docs/rate-limits.md";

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
  return String(result.stdout);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function laneOf(taskId: string) {
  return {
    taskId,
    state: [],
    runId: RUN,
    parentSeq: 0,
    seq: 2,
    name: "try-careful",
    commit: "HEAD",
  };
}

describe("ArchiveRunService on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: RealArchiveBed;
  let top: string;

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  async function made(input: {
    repoId: string;
    index: number;
    title: string;
  }): Promise<string> {
    await bed.createTask(input);
    let path = "";
    await vi.waitFor(async () => {
      const place = await bed.module
        .get(WorktreeService)
        .placeOf(scriptTaskId(input.index));
      expect(place).not.toBeNull();
      path = place?.path ?? "";
    });
    return path;
  }

  async function start(): Promise<{ root: string; kept: string }> {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-archive-")));
    const root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "config", "user.name", "Ada Lovelace");
    git(root, "config", "user.useConfigOnly", "true");
    await writeFile(join(root, "README.md"), "platform\n");
    git(root, "add", "README.md");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    const kept = join(top, "archived-documents");
    bed = await bootRealArchives({
      processes: processes.service,
      path: SETUP_ENV.PATH,
      keptDocuments: kept,
    });
    return { root, kept };
  }

  it("deletes the worktree with its uncommitted file and its lane worktrees, even one whose folder cannot be deleted, keeps the documents and the branch, and leaves the other task's worktree", async () => {
    const { root, kept } = await start();
    const repoId = await bed.seedRepo(root);
    const archived = await made({ repoId, index: 1, title: "Fix the login" });
    const other = await made({ repoId, index: 2, title: "Add billing" });
    const taskFolder = join(archived, ".verdikt", "tasks", SLUG);
    await mkdir(taskFolder, { recursive: true });
    await writeFile(join(taskFolder, "plan.md"), "# Plan\n");
    await mkdir(join(archived, "docs"));
    await writeFile(join(archived, OUTSIDE), "# Rate limits\n");
    await writeFile(join(archived, "notes.txt"), "uncommitted\n");
    await seedFlowRun(bed.module, { runId: RUN, taskId: TASK });
    const [lane] = await bed.module
      .get(WorktreeService)
      .addLanes([laneOf(TASK)]);
    const lanePath = lane?.place.path ?? "";
    const locked = join(lanePath, "locked");
    await mkdir(locked);
    await writeFile(join(locked, "root-owned.txt"), "docker\n");
    await chmod(locked, 0o555);
    expect(lane?.failure).toBeNull();

    await bed.archive(1);

    const { outcome } = await bed.settled(1);
    await chmod(locked, 0o755);
    expect(outcome).toBe("done");
    const worktrees = git(root, "worktree", "list", "--porcelain");
    expect(worktrees).not.toContain(archived);
    expect(worktrees).not.toContain(lanePath);
    expect(await exists(join(lanePath, "README.md"))).toBe(false);
    expect(worktrees).toContain(other);
    expect(git(root, "branch", "--list")).toContain("ada/fix-the-login");
    expect(await exists(join(archived, "notes.txt"))).toBe(false);
    expect(await exists(archived)).toBe(false);
    expect(await exists(other)).toBe(true);
    expect(await exists(join(kept, TASK))).toBe(true);
    await expect(
      bed.module.get(WorktreeService).keptDocuments(TASK),
    ).resolves.toEqual([
      `.verdikt/tasks/${SLUG}/plan.md`,
      `.verdikt/tasks/${SLUG}/task.md`,
    ]);
  });

  it("brings back the uncommitted files of a restored task as they were, and writes nothing in the branches", async () => {
    const { root } = await start();
    await writeFile(join(root, "old.txt"), "old\n");
    await writeFile(join(root, ".gitignore"), "cache/\n");
    git(root, "add", "old.txt", ".gitignore");
    git(root, "commit", "--quiet", "-m", "second");
    const repoId = await bed.seedRepo(root);
    const first = await made({ repoId, index: 1, title: "Fix the login" });
    await writeFile(join(first, "README.md"), "platform\nmodified\n");
    await mkdir(join(first, "src"));
    await writeFile(join(first, "src", "new é.sh"), "#!/bin/sh\n");
    await chmod(join(first, "src", "new é.sh"), 0o755);
    await writeFile(join(first, "staged.txt"), "staged\n");
    git(first, "add", "staged.txt");
    await rm(join(first, "old.txt"));
    await mkdir(join(first, "cache"));
    await writeFile(join(first, "cache", "big"), "ignored\n");
    const branches = git(root, "for-each-ref", "refs/heads");
    const status = (cwd: string) =>
      git(cwd, "add", "--all", "--intent-to-add", ".") +
      git(cwd, "diff", "HEAD", "--binary");
    const before = status(first);

    await bed.archive(1);
    expect((await bed.settled(1)).outcome).toBe("done");
    expect(await exists(first)).toBe(false);
    expect(git(root, "for-each-ref", "refs/heads")).toBe(branches);
    expect(git(root, "for-each-ref", "refs/verdikt/archived")).toContain(TASK);

    await bed.restore(1);
    expect((await bed.restoreSettled(1)).outcome).toBe("done");

    const place = await bed.module.get(WorktreeService).placeOf(TASK);
    const back = place?.path ?? "";
    expect(git(back, "status", "--porcelain").split("\n").toSorted()).toEqual([
      "",
      " D old.txt",
      " M README.md",
      "?? src/",
      "?? staged.txt",
    ]);
    expect(status(back)).toBe(before);
    expect(git(root, "for-each-ref", "refs/heads")).toBe(branches);
    expect(git(root, "for-each-ref", "refs/verdikt/archived")).toBe("");
  });

  it("brings back the artifacts and the lane worktrees of a run that is not over, with their commits and files, at the same place", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const first = await made({ repoId, index: 1, title: "Fix the login" });
    const artifacts = join(first, ".verdikt", "runs", "r1", "try", "careful");
    await mkdir(artifacts, { recursive: true });
    await writeFile(join(first, ".verdikt", "runs", ".gitignore"), "*\n");
    await writeFile(join(artifacts, "summary.md"), "careful\n");
    await seedFlowRun(bed.module, { runId: RUN, taskId: TASK });
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([laneOf(TASK)]);
    const lane = added?.place.path ?? "";
    await writeFile(join(lane, "app.ts"), "committed\n");
    git(lane, "add", "app.ts");
    git(lane, "commit", "--quiet", "-m", "in the lane");
    const head = git(lane, "rev-parse", "HEAD");
    await writeFile(join(lane, "app.ts"), "not committed\n");
    await writeFile(join(lane, "new.ts"), "new\n");
    const status = git(lane, "status", "--porcelain");

    await bed.archive(1);
    expect((await bed.settled(1)).outcome).toBe("done");

    expect(await exists(first)).toBe(false);
    expect(await exists(`${first}.lanes`)).toBe(false);
    expect(git(root, "worktree", "list").trim().split("\n")).toHaveLength(1);
    await expect(
      worktrees.laneAt({ taskId: TASK, runId: RUN, seq: 2 }),
    ).resolves.toBeNull();

    await bed.restore(1);
    expect((await bed.restoreSettled(1)).outcome).toBe("done");

    expect(await readFile(join(artifacts, "summary.md"), "utf8")).toBe(
      "careful\n",
    );
    expect(git(first, "status", "--porcelain")).toBe("");
    await expect(
      worktrees.laneAt({ taskId: TASK, runId: RUN, seq: 2 }),
    ).resolves.toEqual(added?.place);
    expect(git(lane, "rev-parse", "HEAD")).toBe(head);
    expect(git(lane, "status", "--porcelain")).toBe(status);
    expect(await readFile(join(lane, "app.ts"), "utf8")).toBe(
      "not committed\n",
    );
  });

  it("removes for good the lane worktrees of a run that is over", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    await made({ repoId, index: 1, title: "Fix the login" });
    await seedFlowRun(bed.module, { runId: RUN, taskId: TASK });
    const worktrees = bed.module.get(WorktreeService);
    await worktrees.addLanes([laneOf(TASK)]);
    vi.spyOn(worktrees, "removeLanesOfSteps").mockResolvedValue(undefined);
    await stopRunOf(bed.module, RUN);

    await bed.archive(1);

    expect((await bed.settled(1)).outcome).toBe("done");
    await expect(worktrees.lanesOfTask(TASK)).resolves.toEqual([]);
  });

  it("does not finish the restore while a lane worktree cannot come back, and finishes it on the next try", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    await made({ repoId, index: 1, title: "Fix the login" });
    await seedFlowRun(bed.module, { runId: RUN, taskId: TASK });
    const worktrees = bed.module.get(WorktreeService);
    const [added] = await worktrees.addLanes([laneOf(TASK)]);
    await writeFile(join(added?.place.path ?? "", "new.ts"), "new\n");
    await bed.archive(1);
    expect((await bed.settled(1)).outcome).toBe("done");
    vi.spyOn(bed.module.get(GitService), "writeTree").mockResolvedValueOnce(
      false,
    );

    await bed.restore(1);
    expect((await bed.restoreSettled(1)).outcome).toBe("failed");
    await bed.restore(1);
    expect((await bed.restoreSettled(1)).outcome).toBe("done");

    expect(
      await readFile(join(added?.place.path ?? "", "new.ts"), "utf8"),
    ).toBe("new\n");
  });

  it("puts the uncommitted files back on top of the commits the branch gained meanwhile", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const first = await made({ repoId, index: 1, title: "Fix the login" });
    await writeFile(join(first, "notes.txt"), "uncommitted\n");
    const branch = git(first, "branch", "--show-current").trim();
    await bed.archive(1);
    expect((await bed.settled(1)).outcome).toBe("done");
    git(root, "checkout", "--quiet", branch);
    await writeFile(join(root, "later.txt"), "later\n");
    git(root, "add", "later.txt");
    git(root, "commit", "--quiet", "-m", "later");
    git(root, "checkout", "--quiet", "main");

    await bed.restore(1);
    expect((await bed.restoreSettled(1)).outcome).toBe("done");

    const place = await bed.module.get(WorktreeService).placeOf(TASK);
    const back = place?.path ?? "";
    expect(git(back, "status", "--porcelain")).toBe("?? notes.txt\n");
    expect(await exists(join(back, "later.txt"))).toBe(true);
  });

  it("keeps what was written since in a worktree still there, on top of the files put back", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const path = await made({ repoId, index: 1, title: "Fix the login" });
    const worktrees = bed.module.get(WorktreeService);
    await writeFile(join(path, "notes.txt"), "kept\n");
    await writeFile(join(path, "README.md"), "platform\nkept\n");
    await expect(
      worktrees.keepUncommitted({ taskId: TASK, state: [] }),
    ).resolves.toBe(true);
    await writeFile(join(path, "later.txt"), "written since\n");
    await writeFile(join(path, "README.md"), "written since\nplatform\nkept\n");

    await expect(
      worktrees.putBackUncommitted({ taskId: TASK, state: [] }),
    ).resolves.toEqual({
      kind: "put-back",
      conflict: null,
    });

    expect(await readFile(join(path, "later.txt"), "utf8")).toBe(
      "written since\n",
    );
    expect(await readFile(join(path, "README.md"), "utf8")).toContain(
      "written since",
    );
    expect(await readFile(join(path, "notes.txt"), "utf8")).toBe("kept\n");
  });

  it("brings back my version of every file the branch changed too, text, binary, deleted or renamed, and says which and where the other one is", async () => {
    const { root } = await start();
    await writeFile(join(root, "logo.bin"), Buffer.from([0, 1, 2]));
    await writeFile(join(root, "gone.txt"), "gone\n");
    await writeFile(join(root, "moved.txt"), "one\ntwo\nthree\nfour\n");
    await writeFile(join(root, "clean.txt"), "clean\n");
    await writeFile(join(root, "changed.txt"), "changed\n");
    git(root, "add", ".");
    git(root, "commit", "--quiet", "-m", "files");
    const repoId = await bed.seedRepo(root);
    const first = await made({ repoId, index: 1, title: "Fix the login" });
    const branch = git(first, "branch", "--show-current").trim();
    await writeFile(join(first, "README.md"), "mine\n");
    await writeFile(join(first, "logo.bin"), Buffer.from([0, 9, 9]));
    await writeFile(join(first, "new.bin"), Buffer.from([0, 7]));
    await writeFile(join(first, "place"), "a file\n");
    await writeFile(join(first, "changed.txt"), "mine\n");
    await rm(join(first, "gone.txt"));
    await rename(join(first, "moved.txt"), join(first, "mine.txt"));
    await bed.archive(1);
    expect((await bed.settled(1)).outcome).toBe("done");
    git(root, "checkout", "--quiet", branch);
    await writeFile(join(root, "README.md"), "theirs\n");
    await writeFile(join(root, "logo.bin"), Buffer.from([0, 5, 5]));
    await writeFile(join(root, "new.bin"), Buffer.from([0, 8]));
    await mkdir(join(root, "place"));
    await writeFile(join(root, "place", "inside.txt"), "a folder\n");
    await writeFile(join(root, "gone.txt"), "gone\nchanged\n");
    git(root, "mv", "moved.txt", "theirs.txt");
    await rm(join(root, "changed.txt"));
    await writeFile(join(root, "clean.txt"), "clean\nlater\n");
    git(root, "add", ".");
    git(root, "commit", "--quiet", "-m", "later");
    const tip = git(root, "rev-parse", "HEAD").trim();
    git(root, "checkout", "--quiet", "main");

    await bed.restore(1);
    const settled = await bed.restoreSettled(1);

    const back =
      (await bed.module.get(WorktreeService).placeOf(TASK))?.path ?? "";
    expect(await readFile(join(back, "README.md"), "utf8")).toBe("mine\n");
    expect(await readFile(join(back, "logo.bin"))).toEqual(
      Buffer.from([0, 9, 9]),
    );
    expect(await readFile(join(back, "new.bin"))).toEqual(Buffer.from([0, 7]));
    expect(await readFile(join(back, "place"), "utf8")).toBe("a file\n");
    expect(await exists(join(back, "gone.txt"))).toBe(false);
    expect(await exists(join(back, "mine.txt"))).toBe(true);
    expect(await exists(join(back, "theirs.txt"))).toBe(false);
    expect(await readFile(join(back, "clean.txt"), "utf8")).toBe(
      "clean\nlater\n",
    );
    expect(await readFile(join(back, "changed.txt"), "utf8")).toBe("mine\n");
    expect(settled).toMatchObject({
      outcome: "done",
      lostDocuments: [],
      conflict: {
        paths: [
          "README.md",
          "changed.txt",
          "gone.txt",
          "logo.bin",
          "mine.txt",
          "new.bin",
          "place",
          "theirs.txt",
        ],
      },
    });
    expect(git(root, "rev-parse", branch).trim()).toBe(tip);
    const other = settled.conflict?.commit ?? "";
    expect(
      git(root, "show", "--format=", "--name-status", "--no-renames", other)
        .trim()
        .split("\n"),
    ).toEqual([
      "M\tREADME.md",
      "D\tchanged.txt",
      "A\tgone.txt",
      "M\tlogo.bin",
      "D\tmine.txt",
      "M\tnew.bin",
      "D\tplace",
      "A\tplace/inside.txt",
      "A\ttheirs.txt",
    ]);
    expect(git(root, "show", `${other}:README.md`)).toBe("theirs\n");
    expect(
      git(
        root,
        "for-each-ref",
        "--format=%(objectname)",
        "refs/verdikt",
      ).trim(),
    ).toBe(other);
  });

  it("keeps aside what a worktree still there held uncommitted when a file put back replaces it", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const path = await made({ repoId, index: 1, title: "Fix the login" });
    const worktrees = bed.module.get(WorktreeService);
    await writeFile(join(path, "README.md"), "archived\n");
    await expect(
      worktrees.keepUncommitted({ taskId: TASK, state: [] }),
    ).resolves.toBe(true);
    await writeFile(join(path, "README.md"), "written since\n");

    await expect(
      worktrees.keepUncommitted({ taskId: TASK, state: [] }),
    ).resolves.toBe(false);
    const back = await worktrees.putBackUncommitted({
      taskId: TASK,
      state: [],
    });

    expect(await readFile(join(path, "README.md"), "utf8")).toBe("archived\n");
    if (back.kind !== "put-back" || back.conflict === null) {
      throw new Error("no conflict");
    }
    expect(back.conflict.paths).toEqual(["README.md"]);
    expect(git(root, "show", `${back.conflict.commit}:README.md`)).toBe(
      "written since\n",
    );
    expect(git(root, "for-each-ref", "refs/verdikt/replaced")).toContain(
      back.conflict.commit,
    );
  });

  it("says in which commit the uncommitted files are when the branch was deleted, and brings them back once it is there again", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const first = await made({ repoId, index: 1, title: "Fix the login" });
    const branch = git(first, "branch", "--show-current").trim();
    await writeFile(join(first, "README.md"), "mine\n");
    await bed.archive(1);
    expect((await bed.settled(1)).outcome).toBe("done");
    git(root, "branch", "--quiet", "-D", branch);

    await bed.restore(1);
    expect((await bed.restoreSettled(1)).outcome).toBe("failed");
    const { run } = await bed.restoreRun(1);
    expect(run?.failure?.cause).toBe("branch-missing");
    git(root, "branch", branch, `${run?.failure?.detail ?? ""}^`);
    await bed.restore(1);

    expect((await bed.restoreSettled(1)).outcome).toBe("done");
    expect(await readFile(join(first, "README.md"), "utf8")).toBe("mine\n");
  });

  it("archives a task whose folder is no longer a worktree of git, and leaves the folder", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const path = await made({ repoId, index: 1, title: "Fix the login" });
    git(root, "worktree", "remove", "--force", "--force", path);
    await mkdir(path, { recursive: true });
    await writeFile(join(path, "later.txt"), "written since\n");

    await bed.archive(1);

    await expect(bed.settled(1)).resolves.toEqual({ outcome: "done" });
    expect(await readFile(join(path, "later.txt"), "utf8")).toBe(
      "written since\n",
    );
  });

  it("keeps the documents and the uncommitted files of a restore that could not put the files back, archived again", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const path = await made({ repoId, index: 1, title: "Fix the login" });
    const plan = join(path, ".verdikt", "tasks", basename(path), "plan.md");
    await writeFile(plan, "# Plan\n");
    await writeFile(join(path, "notes.txt"), "uncommitted\n");
    await bed.archive(1);
    expect((await bed.settled(1)).outcome).toBe("done");
    vi.spyOn(bed.module.get(GitService), "writeTree").mockResolvedValueOnce(
      false,
    );
    await bed.restore(1);
    expect((await bed.restoreSettled(1)).outcome).toBe("failed");
    expect((await bed.restoreRun(1)).run?.failure?.cause).toBe(
      "uncommitted-not-put-back",
    );
    const later = join(path, ".verdikt", "tasks", basename(path), "later.md");
    await mkdir(dirname(later), { recursive: true });
    await writeFile(later, "# Later\n");

    await bed.archive(1);
    expect((await bed.settled(1)).outcome).toBe("done");
    await bed.restore(1);

    expect((await bed.restoreSettled(1)).outcome).toBe("done");
    expect(await readFile(plan, "utf8")).toBe("# Plan\n");
    expect(await readFile(later, "utf8")).toBe("# Later\n");
    expect(await readFile(join(path, "notes.txt"), "utf8")).toBe(
      "uncommitted\n",
    );
    expect(git(root, "for-each-ref", "refs/verdikt")).toBe("");
  });

  it("fails and keeps the task's worktree while git keeps one of its lane worktrees", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const archived = await made({ repoId, index: 1, title: "Ship the search" });
    const worktrees = bed.module.get(WorktreeService);
    await seedFlowRun(bed.module, { runId: RUN, taskId: TASK });
    const [lane] = await worktrees.addLanes([laneOf(TASK)]);
    expect(lane?.failure).toBeNull();
    vi.spyOn(bed.module.get(GitService), "removeWorktree").mockResolvedValue(
      "timed-out",
    );

    await bed.archive(1);

    await expect(bed.settled(1)).resolves.toMatchObject({ outcome: "failed" });
    expect(await exists(lane?.place.path ?? "")).toBe(true);
    expect(await exists(archived)).toBe(true);
    await expect(worktrees.lanesOfTask(TASK)).resolves.toHaveLength(1);
  });

  it("archives a task whose worktree was deleted by hand, and removes its lane worktree", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const archived = await made({
      repoId,
      index: 1,
      title: "Split the export",
    });
    const worktrees = bed.module.get(WorktreeService);
    await seedFlowRun(bed.module, { runId: RUN, taskId: TASK });
    const [lane] = await worktrees.addLanes([laneOf(TASK)]);
    expect(lane?.failure).toBeNull();
    await rm(archived, { recursive: true, force: true });

    await bed.archive(1);

    await expect(bed.settled(1)).resolves.toMatchObject({ outcome: "done" });
    expect(await exists(lane?.place.path ?? "")).toBe(false);
    expect(git(root, "worktree", "list")).not.toContain(".lanes");
  });
});
