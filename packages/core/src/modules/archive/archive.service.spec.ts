import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { EventBus, ofType } from "@nestjs/cqrs";
import { ArchiveTaskCommand } from "@repo/core/modules/archive/commands/archive-task/archive-task.command";
import { RestoreTaskCommand } from "@repo/core/modules/archive/commands/restore-task/restore-task.command";
import {
  ArchiveRunAggregate,
  type ArchiveStep,
} from "@repo/core/modules/archive/domain/archive-run/archive-run.aggregate";
import { AwaitArchiveQuery } from "@repo/core/modules/archive/queries/await-archive/await-archive.query";
import { AwaitRestoreQuery } from "@repo/core/modules/archive/queries/await-restore/await-restore.query";
import { ArchiveRunService } from "@repo/core/modules/archive/services/archive-run/archive-run.service";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PortService } from "@repo/core/modules/port/port.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import type { ScriptName } from "@repo/core/modules/script/script.config";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionTaskArchivedException } from "@repo/core/modules/session/domain/session/session.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskPanelService } from "@repo/core/modules/task-panel/task-panel.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type ArchiveBed,
  type ArchiveReopenedBed,
  bootArchives,
  reopenArchives,
  bootFlowArchives,
} from "@repo/core/test-utils/archive-run-testing";
import {
  answerStepOf,
  stopRunOf,
  storedRunOf,
} from "@repo/core/test-utils/flow-run-testing";
import {
  archivedTasks,
  createFlowTask,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  fileDatabase,
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
  seedFlowRun,
} from "@repo/core/test-utils/script-testing";
import {
  FAKE_GIT,
  FAKE_HEAD,
  firstSessionIdOf,
  firstSessionOf,
  retryWorktree,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const TASK = scriptTaskId(1);
const RUN_ID = "0190a3c2-7b1e-7c00-8000-00000000f10e";
const SLUG = "fix-the-login";
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/${SLUG}`;
const TEARDOWN = "#!/bin/sh\ndocker compose down\n";
const FIRST_PID = 5000;
const OUTSIDE = "docs/rate-limits.md";
const TEARDOWN_MS = 200;
const EXITED = { code: 0, signal: null, error: null };

type ScriptView = Awaited<ReturnType<ArchiveBed["views"]["view"]>>;

describe("ArchiveService", () => {
  let bed: ArchiveBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function boot(): Promise<void> {
    bed = await bootArchives({ teardownMs: TEARDOWN_MS });
  }

  function viewOf(script: ScriptName): Promise<ScriptView> {
    return bed.views.view(TASK, script);
  }

  async function scriptIs(
    script: ScriptName,
    statuses: string[],
  ): Promise<ScriptView> {
    let view: ScriptView | null = null;
    await vi.waitFor(async () => {
      view = await viewOf(script);
      expect(statuses).toContain(view.state.status);
    });
    if (view === null) throw new Error("no view was read");
    return view;
  }

  async function readyTask(index = 1, title = "Fix the login"): Promise<void> {
    await bed.createTask({ index, title });
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).placeOf(scriptTaskId(index)),
      ).resolves.not.toBeNull();
    });
  }

  async function approveTeardown(): Promise<void> {
    const asked = await scriptIs("teardown", ["waiting"]);
    await bed.service.approve({
      taskId: TASK,
      script: "teardown",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
  }

  async function trustTeardown(): Promise<void> {
    bed.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await readyTask();
    await scriptIs("launch", ["absent"]);
    await bed.turnTask({ index: 1, state: "off" });
    await approveTeardown();
    bed.processes.exit(teardownPids()[0] ?? 0, EXITED);
    await scriptIs("teardown", ["passed"]);
    await bed.turnTask({ index: 1, state: "on" });
  }

  function teardownPids(): number[] {
    return bed.processes.spawned.flatMap((spawned, index) =>
      spawned.args.includes(".verdikt/teardown.sh") ? [FIRST_PID + index] : [],
    );
  }

  function archive(index = 1): Promise<void> {
    return bed.archive(index);
  }

  function settled(index = 1) {
    return bed.settled(index);
  }

  function runs(): Promise<ArchiveRunAggregate[]> {
    return bed.runs.findAll();
  }

  function listedIds(): Promise<string[]> {
    return bed.listedIds();
  }

  function worktreePaths(): string[] {
    return bed.git.worktreesOf(ROOT).map((worktree) => worktree.path);
  }

  it("interrupts the working step of the task it archives, and never cancels its flow run", async () => {
    await boot();
    await readyTask();
    await seedFlowRun(bed.module, { runId: RUN_ID, taskId: TASK, steps: 1 });

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    const run = await storedRunOf(bed.module, RUN_ID);
    expect(run.status).toBe("interrupted");
    expect(run.steps.map(({ status }) => status)).toEqual(["interrupted"]);
  });

  it("leaves the flow run as it is when the task could not be archived", async () => {
    await boot();
    await readyTask();
    await seedFlowRun(bed.module, { runId: RUN_ID, taskId: TASK, steps: 1 });
    vi.spyOn(bed.module.get(TaskService), "archive").mockRejectedValue(
      new Error("the database is locked"),
    );

    await expect(archive()).rejects.toThrow("the database is locked");

    const run = await storedRunOf(bed.module, RUN_ID);
    expect(run.status).toBe("running");
    await expect(listedIds()).resolves.toEqual([TASK]);
  });

  it("keeps the worktree when the flow runs of the task could not be put away", async () => {
    await boot();
    await readyTask();
    vi.spyOn(bed.module.get(FlowService), "putRunsAway").mockResolvedValue(
      false,
    );

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "failed" });
    await expect(listedIds()).resolves.toEqual([]);
    expect(worktreePaths()).toEqual([WORKTREE]);
  });

  it("writes its archive run before the task is archived, answers while teardown runs, then deletes the worktree and keeps the branch", async () => {
    await boot();
    await trustTeardown();
    const tasks = bed.module.get(TaskService);
    const archiveTask = tasks.archive.bind(tasks);
    const runsAtArchive: string[] = [];
    vi.spyOn(tasks, "archive").mockImplementation(async (taskId, input) => {
      runsAtArchive.push(...(await runs()).map((run) => run.taskId));
      return archiveTask(taskId, input);
    });

    await archive();

    expect(runsAtArchive).toEqual([TASK]);
    await expect(listedIds()).resolves.toEqual([]);
    await scriptIs("teardown", ["running"]);
    expect(worktreePaths()).toEqual([WORKTREE]);
    bed.processes.exit(teardownPids()[1] ?? 0, EXITED);
    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(worktreePaths()).toEqual([]);
    await expect(bed.git.branches({ git: "", root: ROOT })).resolves.toContain(
      "ada/fix-the-login",
    );
    await expect(runs()).resolves.toEqual([]);
    expect(teardownPids()).toHaveLength(2);
  });

  it("holds the teardown before it waits for it, and runs the teardown of an on task once", async () => {
    await boot();
    await trustTeardown();
    const scripts = bed.module.get(ScriptService);
    const ended = scripts.teardownEnded.bind(scripts);
    const waits: { ended: boolean }[] = [];
    vi.spyOn(scripts, "teardownEnded").mockImplementation((taskId, until) => {
      const wait = { ended: false };
      waits.push(wait);
      return ended(taskId, until).then((end) => {
        wait.ended = true;
        return end;
      });
    });
    const published = vi.spyOn(bed.events, "publish");
    const before = teardownPids().length;

    await archive();
    await scriptIs("teardown", ["running"]);
    await vi.waitFor(() => {
      expect(waits).toHaveLength(1);
    });

    expect(waits).toEqual([{ ended: false }]);
    bed.processes.exit(teardownPids()[before] ?? 0, EXITED);
    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(waits).toEqual([{ ended: true }]);
    expect(
      published.mock.calls.filter(
        ([event]) => "state" in event && event.state === "off",
      ),
    ).toEqual([[expect.objectContaining({ taskId: TASK, state: "off" })]]);
    expect(teardownPids()).toHaveLength(before + 1);
    await expect(viewOf("teardown")).resolves.toMatchObject({
      state: { status: "passed" },
    });
  });

  it("turns the sessions off once more when they failed to turn off, then keeps cleaning", async () => {
    await boot();
    await readyTask();
    const turnOffAll = vi
      .spyOn(bed.module.get(SessionService), "turnOffAll")
      .mockRejectedValueOnce(new Error("boom"));

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(turnOffAll).toHaveBeenCalledTimes(2);
    await expect(bed.module.get(TaskService).isArchived(TASK)).resolves.toBe(
      true,
    );
    expect(worktreePaths()).toEqual([]);
    await expect(runs()).resolves.toEqual([]);
  });

  it("fails with sessions, and keeps the worktree and its run, when the sessions fail to turn off twice", async () => {
    await boot();
    await readyTask();
    vi.spyOn(bed.module.get(SessionService), "turnOffAll").mockRejectedValue(
      new Error("boom"),
    );

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "failed" });
    await expect(bed.module.get(TaskService).isArchived(TASK)).resolves.toBe(
      true,
    );
    expect(worktreePaths()).toEqual([WORKTREE]);
    await expect(runs()).resolves.toMatchObject([
      { step: "teardown", failure: "sessions" },
    ]);
  });

  it("answers settled asked while the archive is still being written with how its cleaning ends", async () => {
    await boot();
    await readyTask();
    await bed.git.unlockWorktree({ git: "", root: ROOT, path: WORKTREE });
    await bed.git.lockWorktree({
      git: "",
      root: ROOT,
      path: WORKTREE,
      reason: "mine",
    });

    const archiving = bed.archives.archive(TASK);
    const outcome = bed.archives.settled(TASK);
    await archiving;

    await expect(outcome).resolves.toBe("failed");
  });

  it("runs no second teardown for a task already off", async () => {
    await boot();
    await trustTeardown();
    await bed.turnTask({ index: 1, state: "off" });
    await scriptIs("teardown", ["running"]);
    bed.processes.exit(teardownPids()[1] ?? 0, EXITED);
    await scriptIs("teardown", ["passed"]);

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(teardownPids()).toHaveLength(2);
  });

  it("is not held by a teardown the user has not trusted", async () => {
    await boot();
    bed.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await readyTask();

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    await expect(viewOf("teardown")).resolves.toMatchObject({
      state: { status: "waiting" },
    });
    expect(teardownPids()).toEqual([]);
    expect(worktreePaths()).toEqual([]);
  });

  it("stops a teardown that outlasts its bound, then deletes the worktree", async () => {
    await boot();
    await trustTeardown();

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    await expect(viewOf("teardown")).resolves.toMatchObject({
      state: { status: "failed", end: { failure: "stopped" } },
    });
    expect(worktreePaths()).toEqual([]);
  });

  it("keeps the task folder only, not a Markdown file elsewhere in the worktree", async () => {
    await boot();
    await readyTask();
    bed.disk.writeFile({ path: `${WORKTREE}/${OUTSIDE}`, content: "# Rate" });

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    await expect(bed.disk.keptDocuments(TASK)).resolves.toEqual([
      `.verdikt/tasks/${SLUG}/task.md`,
    ]);
    expect(worktreePaths()).toEqual([]);
  });

  it("stops before the removal when a document cannot be read, and leaves the worktree", async () => {
    await boot();
    await readyTask();
    bed.disk.lock(`${WORKTREE}/.verdikt/tasks/${SLUG}/task.md`);
    const remove = vi.spyOn(bed.module.get(WorktreeService), "remove");

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "failed" });
    expect(remove).not.toHaveBeenCalled();
    expect(worktreePaths()).toEqual([WORKTREE]);
    await expect(runs()).resolves.toMatchObject([
      { taskId: TASK, step: "documents", failure: "documents" },
    ]);
    await expect(bed.module.get(TaskService).isArchived(TASK)).resolves.toBe(
      true,
    );
  });

  it("archives with no document count when the list cannot be read", async () => {
    await boot();
    await readyTask();
    bed.disk.failReads(true);

    await archive();
    bed.disk.failReads(false);

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    await expect(bed.archivedTasks()).resolves.toMatchObject([
      { id: TASK, documentCount: null },
    ]);
  });

  it("enters the archived list with its document count, and leaves the task list", async () => {
    await boot();
    await readyTask();

    await archive();

    await expect(listedIds()).resolves.toEqual([]);
    await expect(bed.archivedTasks()).resolves.toMatchObject([
      { id: TASK, documentCount: 1 },
    ]);
  });

  it("discards uncommitted files with the worktree", async () => {
    await boot();
    await readyTask();
    bed.git.dirty(WORKTREE);

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(worktreePaths()).toEqual([]);
  });

  it("keeps the code of the runs of the archived task when it removes its worktree", async () => {
    await boot();
    await readyTask();
    const place = await bed.module.get(WorktreeService).placeOf(TASK);
    const at = { git: FAKE_GIT, root: place?.path ?? "" };
    const commit = await bed.git.snapshot({
      ...at,
      parent: FAKE_HEAD,
      message: "start",
    });
    const refs = [
      `refs/verdikt/checkpoints/${TASK}/r1/0`,
      `refs/verdikt/runs/${TASK}/r1/try/start`,
    ];
    for (const ref of refs) {
      await bed.git.setRef({ ...at, ref, commit: commit ?? "" });
    }

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(worktreePaths()).toEqual([]);
    expect(bed.git.refsOf(ROOT)).toEqual(refs);
  });

  it.each([
    "outside-worktrees",
    "not-a-folder",
    "repo-root",
    "other-device",
    "locked-by-other",
    "uncommitted",
    "timed-out",
    "unknown",
  ] as const)(
    "fails when the removal stops at %s, and the task stays archived",
    async (stop) => {
      await boot();
      await readyTask();
      vi.spyOn(bed.module.get(WorktreeService), "remove").mockResolvedValue({
        git: "registered",
        disk: "present",
        stopped: stop,
      });

      await archive();

      await expect(settled()).resolves.toEqual({ outcome: "failed" });
      await expect(runs()).resolves.toMatchObject([
        { step: "removal", failure: stop },
      ]);
      await expect(bed.module.get(TaskService).isArchived(TASK)).resolves.toBe(
        true,
      );
      await expect(listedIds()).resolves.toEqual([]);
    },
  );

  it("keeps the worktree of the task while a lane of it stays, and removes both when it is asked again", async () => {
    await boot();
    await readyTask();
    const worktrees = bed.module.get(WorktreeService);
    vi.spyOn(worktrees, "clearLanes").mockResolvedValueOnce(false);
    const removed = vi.spyOn(worktrees, "remove");

    await archive();

    await expect(settled()).resolves.toMatchObject({ outcome: "failed" });
    expect(removed).not.toHaveBeenCalled();
    await expect(bed.runs.getById(TASK)).resolves.toMatchObject({
      failure: "lanes",
      step: "removal",
    });

    await bed.module.get(ArchiveRunService).resume(
      (await bed.runs.getById(TASK)) ??
        ArchiveRunAggregate.start({
          taskId: TASK,
          repoRoot: ROOT,
          at: new Date(),
        }),
    );

    expect(removed).toHaveBeenCalledTimes(1);
  });

  it("fails on a worktree someone else locked, and leaves it", async () => {
    await boot();
    await readyTask();
    await bed.git.unlockWorktree({ git: "", root: ROOT, path: WORKTREE });
    await bed.git.lockWorktree({
      git: "",
      root: ROOT,
      path: WORKTREE,
      reason: "mine",
    });

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "failed" });
    expect(worktreePaths()).toEqual([WORKTREE]);
  });

  it("is done when the task has no worktree left", async () => {
    await boot();
    await readyTask();
    vi.spyOn(bed.module.get(WorktreeService), "remove").mockResolvedValue({
      git: "unregistered",
      disk: "unknown",
      stopped: "no-worktree",
    });

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    await expect(runs()).resolves.toEqual([]);
  });

  it("waits for a worktree being tried again, then deletes it", async () => {
    await boot();
    vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("timed-out");
    await bed.createTask({ index: 1, title: "Fix the login" });
    const listed = Promise.withResolvers<[]>();
    const reading = vi
      .spyOn(bed.git, "worktrees")
      .mockReturnValueOnce(listed.promise);
    const retrying = retryWorktree(bed, TASK);
    await vi.waitFor(() => {
      expect(reading).toHaveBeenCalled();
    });

    await archive();
    const ending = settled();
    await expect(
      Promise.race([ending, delay(TEARDOWN_MS * 2, "waiting")]),
    ).resolves.toBe("waiting");
    listed.resolve([]);
    await retrying;

    await expect(ending).resolves.toEqual({ outcome: "done" });
    expect(worktreePaths()).toEqual([]);
    await expect(listedIds()).resolves.toEqual([]);
  });

  it("is done with no repo read when the task has no ready worktree", async () => {
    await boot();
    await readyTask();
    vi.spyOn(bed.module.get(WorktreeService), "placeOf").mockResolvedValue(
      null,
    );
    const get = vi.spyOn(bed.module.get(RepoService), "get");

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    await expect(runs()).resolves.toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });

  it("fails with repo-missing, and keeps the worktree and its run, when the repo of its worktree cannot be read", async () => {
    await boot();
    await readyTask();
    vi.spyOn(bed.module.get(RepoService), "get").mockRejectedValue(
      new RepoGoneException("no repo has this id"),
    );

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "failed" });
    expect(worktreePaths()).toEqual([WORKTREE]);
    await expect(runs()).resolves.toMatchObject([
      { step: "removal", failure: "repo-missing" },
    ]);
  });

  it("fails as unknown, and keeps the worktree, when a step throws", async () => {
    await boot();
    await readyTask();
    vi.spyOn(
      bed.module.get(WorktreeService),
      "keepDocuments",
    ).mockRejectedValueOnce(new Error("the disk is gone"));

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "failed" });
    expect(worktreePaths()).toEqual([WORKTREE]);
    await expect(runs()).resolves.toMatchObject([
      { step: "documents", failure: "unknown" },
    ]);
  });

  it("fails as unknown, not as repo-missing, when the repo could not be read this time", async () => {
    await boot();
    await readyTask();
    const worktrees = bed.module.get(WorktreeService);
    const keep = worktrees.keepDocuments.bind(worktrees);
    const get = vi
      .spyOn(bed.module.get(RepoService), "get")
      .mockRejectedValue(new RepoGoneException("no repo has this id"));
    vi.spyOn(worktrees, "keepDocuments").mockImplementationOnce((input) => {
      get.mockRejectedValue(new Error("the database is locked"));
      return keep(input);
    });

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "failed" });
    expect(worktreePaths()).toEqual([WORKTREE]);
    await expect(runs()).resolves.toMatchObject([
      { step: "removal", failure: "unknown" },
    ]);
  });

  it("keeps nothing, and is done, for a task without a task folder", async () => {
    await boot();
    await readyTask();
    const worktrees = bed.module.get(WorktreeService);
    vi.spyOn(worktrees, "taskFolderOf").mockResolvedValueOnce(null);
    const kept = vi.spyOn(worktrees, "keepDocuments");

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(kept).not.toHaveBeenCalled();
  });

  it("refuses to archive, and keeps the task and no run, when the repo could not be read", async () => {
    await boot();
    await readyTask();
    vi.spyOn(bed.module.get(RepoService), "get").mockRejectedValue(
      new Error("the database is locked"),
    );

    await expect(archive()).rejects.toThrow("the database is locked");

    await expect(listedIds()).resolves.toEqual([TASK]);
    await expect(runs()).resolves.toEqual([]);
  });

  it("answers done for a task restored since a cleanup that failed", async () => {
    await boot();
    await readyTask();
    vi.spyOn(
      bed.module.get(WorktreeService),
      "keepDocuments",
    ).mockRejectedValueOnce(new Error("the disk is gone"));
    await archive();
    await expect(settled()).resolves.toEqual({ outcome: "failed" });

    await bed.restore(1);
    await bed.restoreSettled(1);

    await expect(settled()).resolves.toEqual({ outcome: "done" });
  });

  it("writes the run of an archive again once the cleanup before it deleted it, and answers how its own cleanup ends", async () => {
    await boot();
    await readyTask();
    const worktrees = bed.module.get(WorktreeService);
    const scripts = bed.module.get(ScriptService);
    const remove = worktrees.remove.bind(worktrees);
    const teardownEnded = scripts.teardownEnded.bind(scripts);
    const removing = Promise.withResolvers<undefined>();
    const removal = Promise.withResolvers<undefined>();
    const waiting = Promise.withResolvers<undefined>();
    const teardown = Promise.withResolvers<undefined>();
    vi.spyOn(worktrees, "remove").mockImplementationOnce(async (input) => {
      removing.resolve(undefined);
      await removal.promise;
      return remove(input);
    });
    await archive();
    await removing.promise;
    await bed.restore(1);
    vi.spyOn(scripts, "teardownEnded").mockImplementationOnce(
      async (taskId, until) => {
        waiting.resolve(undefined);
        await teardown.promise;
        return teardownEnded(taskId, until);
      },
    );
    await archive();

    removal.resolve(undefined);
    await waiting.promise;

    await expect(runs()).resolves.toMatchObject([
      { taskId: TASK, step: "teardown", failure: null },
    ]);
    const outcome = settled();
    teardown.resolve(undefined);
    await expect(outcome).resolves.toEqual({ outcome: "done" });
    await expect(runs()).resolves.toEqual([]);
  });

  it("cleans once a task archived while the start still reads the runs", async () => {
    await boot();
    await readyTask();
    const worktrees = bed.module.get(WorktreeService);
    const findAll = bed.runs.findAll.bind(bed.runs);
    vi.spyOn(bed.runs, "findAll").mockImplementationOnce(async () => {
      await delay(50);
      return findAll();
    });
    const keep = worktrees.keepDocuments.bind(worktrees);
    vi.spyOn(worktrees, "keepDocuments").mockImplementation(async (input) => {
      await delay(100);
      return keep(input);
    });
    const removed = vi.spyOn(worktrees, "remove");

    bed.archives.onApplicationBootstrap();
    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(removed).toHaveBeenCalledTimes(1);
  });

  it.each(["port release", "run delete"] as const)(
    "is done once the worktree is deleted, even when the %s fails, and keeps the run for the next start",
    async (step) => {
      await boot();
      await readyTask();
      if (step === "port release") {
        vi.spyOn(bed.module.get(PortService), "release").mockRejectedValueOnce(
          new Error("disk full"),
        );
      } else {
        vi.spyOn(bed.runs, "delete").mockRejectedValueOnce(
          new Error("disk full"),
        );
      }

      await archive();

      await expect(settled()).resolves.toEqual({ outcome: "done" });
      expect(worktreePaths()).toEqual([]);
      await expect(runs()).resolves.toMatchObject([
        { step: "removal", failure: null },
      ]);
    },
  );

  it("releases the task's port range, which the next task then takes", async () => {
    await boot();
    await readyTask();
    const ports = bed.module.get(PortService);
    const range = await ports.claim(TASK);
    await readyTask(2, "Add billing");
    await ports.claim(scriptTaskId(2));

    await archive();
    await expect(settled()).resolves.toEqual({ outcome: "done" });

    await expect(ports.find(TASK)).resolves.toBeNull();
    await readyTask(3, "Rate limits");
    await expect(ports.claim(scriptTaskId(3))).resolves.toEqual(range);
  });

  it("forgets the last screens of the task's sessions once its cleanup is done, and keeps the other task's", async () => {
    await boot();
    await readyTask();
    await readyTask(2, "Add billing");
    const sessions = bed.module.get(SessionService);
    const [first, other] = [TASK, scriptTaskId(2)].map(firstSessionIdOf);
    await sessions.keepScreen(first ?? "", "Done.");
    await sessions.keepScreen(other ?? "", "Billing added.");

    await archive();
    await expect(settled()).resolves.toEqual({ outcome: "done" });

    await expect(sessions.lastScreen(first ?? "")).resolves.toBeNull();
    await expect(sessions.lastScreen(other ?? "")).resolves.toBe(
      "Billing added.",
    );
  });

  it("forgets the task's panel once its cleanup is done, and keeps the other task's", async () => {
    await boot();
    await readyTask();
    await readyTask(2, "Add billing");
    const panels = bed.module.get(TaskPanelService);
    const other = scriptTaskId(2);
    for (const taskId of [TASK, other]) {
      await panels.keep({
        taskId,
        tabs: [],
        active: null,
        full: false,
        dw: null,
        search: null,
        viewPosition: null,
        lastSessionId: null,
        savedAt: 1,
      });
    }

    await archive();
    await expect(settled()).resolves.toEqual({ outcome: "done" });

    await expect(panels.list()).resolves.toMatchObject([{ taskId: other }]);
  });

  it("archives once when asked twice at the same time", async () => {
    await boot();
    await readyTask();
    const tasks = bed.module.get(TaskService);
    const archived = vi.spyOn(tasks, "archive");
    const saved = vi.spyOn(bed.runs, "save");

    await Promise.all([archive(), archive()]);

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(archived).toHaveBeenCalledTimes(1);
    expect(saved).toHaveBeenCalledTimes(3);
  });

  it("refuses a task it does not know, and writes no archive run", async () => {
    await boot();

    await expect(archive(9)).rejects.toMatchObject({
      code: "GENERIC.ARGUMENT_INVALID",
    });
    await expect(runs()).resolves.toEqual([]);
  });

  it("deletes its archive run when the task cannot be archived", async () => {
    await boot();
    await readyTask();
    vi.spyOn(bed.module.get(TaskService), "archive").mockRejectedValueOnce(
      new Error("boom"),
    );

    await expect(archive()).rejects.toThrow("boom");

    await expect(runs()).resolves.toEqual([]);
    await expect(listedIds()).resolves.toEqual([TASK]);
    expect(worktreePaths()).toEqual([WORKTREE]);
  });

  it("deletes its archive run and cleans nothing when the task was archived by another writer meanwhile", async () => {
    await boot();
    await readyTask();
    const tasks = bed.module.get(TaskService);
    await tasks.archive(TASK, { documents: null });
    vi.spyOn(tasks, "isArchived").mockResolvedValueOnce(false);
    const saved = vi.spyOn(bed.runs, "save");

    await archive();

    expect(saved).toHaveBeenCalledTimes(1);
    await expect(runs()).resolves.toEqual([]);
    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(worktreePaths()).toEqual([WORKTREE]);
  });

  it("restores a session of a task in the list, and refuses one of an archived task", async () => {
    await boot();
    await readyTask();
    const sessions = bed.module.get(SessionService);
    const sessionId = firstSessionIdOf(TASK);
    const listed = async (): Promise<string[]> =>
      ((await sessions.forTasks([TASK])).get(TASK) ?? []).map(({ id }) => id);
    await sessions.archive(sessionId);
    await expect(listed()).resolves.toEqual([]);

    await bed.archives.restoreSession({ taskId: TASK, sessionId });

    await expect(listed()).resolves.toEqual([sessionId]);
    await sessions.archive(sessionId);
    await archive();
    await settled();
    await expect(
      bed.archives.restoreSession({ taskId: TASK, sessionId }),
    ).rejects.toBeInstanceOf(SessionTaskArchivedException);
    await expect(listed()).resolves.toEqual([]);
  });

  it("answers settled once the cleaning ends, and done for a task never archived", async () => {
    await boot();
    await trustTeardown();
    await expect(settled()).resolves.toEqual({ outcome: "done" });

    await archive();
    let outcome: Awaited<ReturnType<typeof settled>> | null = null;
    const answered = settled().then((answer) => {
      outcome = answer;
      return answer;
    });
    await scriptIs("teardown", ["running"]);

    expect(outcome).toBeNull();
    bed.processes.exit(teardownPids()[1] ?? 0, EXITED);
    await answered;
    expect(outcome).toEqual({ outcome: "done" });
    await expect(settled()).resolves.toEqual({ outcome: "done" });
  });
});

describe("ArchiveService after a stop", () => {
  let top: string;
  let first: ArchiveBed;
  let bed: ArchiveBed | ArchiveReopenedBed;

  afterEach(async () => {
    await bed.module.close();
    await rm(top, { recursive: true, force: true });
  });

  function options() {
    return {
      teardownMs: TEARDOWN_MS,
      dialect: fileDatabase(join(top, "app.db")),
    };
  }

  async function bootFirst(): Promise<void> {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-archive-")));
    first = await bootArchives(options());
    bed = first;
    await first.createTask({ index: 1, title: "Fix the login" });
    await vi.waitFor(async () => {
      await expect(
        first.module.get(WorktreeService).placeOf(TASK),
      ).resolves.not.toBeNull();
    });
  }

  async function stoppedAt(
    step: ArchiveStep,
    {
      archived = true,
      repoRoot = ROOT,
      failure = null,
    }: {
      archived?: boolean;
      repoRoot?: string | null;
      failure?: string | null;
    } = {},
  ): Promise<void> {
    const run = ArchiveRunAggregate.start({
      taskId: TASK,
      repoRoot,
      at: first.clock.now(),
    });
    if (step !== "teardown") {
      run.reach(step, first.clock.now());
    }
    if (failure !== null) {
      run.fail(failure, first.clock.now());
    }
    await first.runs.save(run);
    if (archived) {
      await first.module.get(TaskService).archive(TASK, { documents: 1 });
    }
    await first.module.close();
  }

  async function reopen(teardownMs = TEARDOWN_MS): Promise<ArchiveReopenedBed> {
    const reopened = await reopenArchives(first, {
      ...options(),
      teardownMs,
    });
    bed = reopened;
    return reopened;
  }

  function worktreePaths(): string[] {
    return first.git.worktreesOf(ROOT).map((worktree) => worktree.path);
  }

  function teardowns(): number {
    return first.processes.spawned.filter((spawned) =>
      spawned.args.includes(".verdikt/teardown.sh"),
    ).length;
  }

  async function teardownIs(statuses: string[]): Promise<void> {
    await vi.waitFor(async () => {
      const view = await first.views.view(TASK, "teardown");
      expect(statuses).toContain(view.state.status);
    });
  }

  async function stoppedAtTrustedTeardown(): Promise<void> {
    first.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await first.turnTask({ index: 1, state: "off" });
    await teardownIs(["waiting"]);
    const asked = await first.views.view(TASK, "teardown");
    await first.service.approve({
      taskId: TASK,
      script: "teardown",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
    first.processes.exit(FIRST_PID, EXITED);
    await teardownIs(["passed"]);
    await first.turnTask({ index: 1, state: "on" });
    await stoppedAt("teardown");
    const removeWorktree = first.git.removeWorktree.bind(first.git);
    vi.spyOn(first.git, "removeWorktree").mockImplementation(async (input) => {
      const removal = await removeWorktree(input);
      first.disk.dropFolder(input.path);
      return removal;
    });
  }

  function endLastTeardown(): void {
    first.processes.exit(
      FIRST_PID + first.processes.spawned.length - 1,
      EXITED,
    );
  }

  const LONG_TEARDOWN_MS = 60_000;

  it("is ready while a resumed cleanup still runs, and a restore right after shows its run, then waits for that cleanup", async () => {
    await bootFirst();
    await stoppedAtTrustedTeardown();
    const before = teardowns();

    const reopened = await reopen(LONG_TEARDOWN_MS);
    await reopened.archives.whenReady();
    await vi.waitFor(() => {
      expect(teardowns()).toBe(before + 1);
    });
    await expect(reopened.runs.findAll()).resolves.toHaveLength(1);
    await reopened.restore(1);

    await vi.waitFor(async () => {
      await expect(reopened.restoreRun(1)).resolves.toMatchObject({
        run: { step: "worktree", failure: null },
      });
    });
    expect(worktreePaths()).toEqual([WORKTREE]);
    endLastTeardown();
    await expect(reopened.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });
    await expect(reopened.runs.findAll()).resolves.toEqual([]);
    expect(worktreePaths()).toEqual([WORKTREE]);
  });

  it("archives at once a task whose restore waits behind its cleanup, then cleans once that cleanup ends", async () => {
    await bootFirst();
    await stoppedAtTrustedTeardown();

    const reopened = await reopen(LONG_TEARDOWN_MS);
    await reopened.archives.whenReady();
    const worktrees = reopened.module.get(WorktreeService);
    const kept = vi.spyOn(worktrees, "keepDocuments");
    const removed = vi.spyOn(worktrees, "remove");
    await reopened.restore(1);
    await reopened.archive(1);

    await expect(reopened.restoreRuns.findAll()).resolves.toEqual([]);
    await expect(
      reopened.module.get(TaskService).isArchived(TASK),
    ).resolves.toBe(true);
    endLastTeardown();
    await vi.waitFor(() => {
      expect(teardowns()).toBeGreaterThan(0);
    });
    await expect(reopened.settled(1)).resolves.toEqual({ outcome: "done" });
    expect(worktreePaths()).toEqual([]);
    await expect(reopened.runs.findAll()).resolves.toEqual([]);
    expect(kept.mock.invocationCallOrder[1]).toBeGreaterThan(
      removed.mock.invocationCallOrder[0] ?? Infinity,
    );
  });

  it("keeps the sessions failure of an archive asked while an earlier cleanup runs, once that cleanup ends", async () => {
    await bootFirst();
    await stoppedAtTrustedTeardown();
    const reopened = await reopen(LONG_TEARDOWN_MS);
    await reopened.archives.whenReady();
    const removed = vi.spyOn(reopened.module.get(WorktreeService), "remove");
    vi.spyOn(
      reopened.module.get(SessionService),
      "turnOffAll",
    ).mockRejectedValue(new Error("boom"));
    await reopened.restore(1);

    await reopened.archive(1);
    endLastTeardown();

    await expect(reopened.settled(1)).resolves.toEqual({ outcome: "failed" });
    expect(removed).toHaveBeenCalledTimes(1);
    await expect(reopened.runs.findAll()).resolves.toMatchObject([
      { taskId: TASK, step: "teardown", failure: "sessions" },
    ]);
  });

  it("is ready while the sessions of a run failed on them still turn off", async () => {
    await bootFirst();
    await stoppedAt("teardown", { failure: "sessions" });
    vi.spyOn(SessionService.prototype, "turnOffAll").mockReturnValue(
      new Promise(() => undefined),
    );

    const reopened = await reopen();

    await expect(reopened.archives.whenReady()).resolves.toBeUndefined();
    vi.restoreAllMocks();
  });

  it("runs teardown again when it stopped at teardown, then deletes the worktree", async () => {
    await bootFirst();
    first.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await first.turnTask({ index: 1, state: "off" });
    await teardownIs(["waiting"]);
    const asked = await first.views.view(TASK, "teardown");
    await first.service.approve({
      taskId: TASK,
      script: "teardown",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
    first.processes.exit(FIRST_PID, EXITED);
    await teardownIs(["passed"]);
    await first.turnTask({ index: 1, state: "on" });
    await stoppedAt("teardown");
    const before = teardowns();

    const reopened = await reopen();

    await vi.waitFor(() => {
      expect(teardowns()).toBe(before + 1);
    });
    await expect(reopened.settled(1)).resolves.toEqual({ outcome: "done" });
    await expect(reopened.runs.findAll()).resolves.toEqual([]);
    expect(worktreePaths()).toEqual([]);
  });

  it.each<"teardown" | "documents">(["teardown", "documents"])(
    "goes no further than %s once the app stops, and ends at the next start",
    async (step) => {
      await bootFirst();
      const worktrees = first.module.get(WorktreeService);
      const scripts = first.module.get(ScriptService);
      const teardownEnded = scripts.teardownEnded.bind(scripts);
      const keep = worktrees.keepDocuments.bind(worktrees);
      const reached = Promise.withResolvers<undefined>();
      const stopped = Promise.withResolvers<undefined>();
      const holds = async (at: typeof step): Promise<void> => {
        if (at === step) {
          reached.resolve(undefined);
          await stopped.promise;
        }
      };
      vi.spyOn(scripts, "teardownEnded").mockImplementation(
        async (taskId, until) => {
          until.signal.addEventListener("abort", () => {
            stopped.resolve(undefined);
          });
          await holds("teardown");
          return teardownEnded(taskId, until);
        },
      );
      const kept = vi
        .spyOn(worktrees, "keepDocuments")
        .mockImplementation(async (input) => {
          await holds("documents");
          return keep(input);
        });
      const removed = vi.spyOn(worktrees, "remove");
      await first.archive(1);
      const outcome = first.archives.settled(TASK);
      await reached.promise;

      await first.module.close();

      await expect(outcome).resolves.toBe("failed");
      expect(kept).toHaveBeenCalledTimes(step === "teardown" ? 0 : 1);
      expect(removed).not.toHaveBeenCalled();
      const reopened = await reopen();
      await expect(reopened.settled(1)).resolves.toEqual({ outcome: "done" });
      expect(worktreePaths()).toEqual([]);
      await expect(reopened.runs.findAll()).resolves.toEqual([]);
    },
  );

  it("keeps the documents and deletes the worktree when it stopped at the documents", async () => {
    await bootFirst();
    await stoppedAt("documents");

    const reopened = await reopen();
    await reopened.archives.whenReady();
    await reopened.settled(1);

    await expect(first.disk.keptDocuments(TASK)).resolves.toEqual([
      `.verdikt/tasks/${SLUG}/task.md`,
    ]);
    expect(worktreePaths()).toEqual([]);
    await expect(reopened.runs.findAll()).resolves.toEqual([]);
    await expect(reopened.settled(1)).resolves.toEqual({ outcome: "done" });
  });

  it("only deletes the worktree when it stopped at the removal", async () => {
    await bootFirst();
    await stoppedAt("removal");
    const before = teardowns();

    const reopened = await reopen();
    const outcome = reopened.settled(1);
    await reopened.archives.whenReady();

    await expect(outcome).resolves.toEqual({ outcome: "done" });
    expect(worktreePaths()).toEqual([]);
    await expect(first.disk.keptDocuments(TASK)).resolves.toBeNull();
    expect(teardowns()).toBe(before);
    await expect(reopened.runs.findAll()).resolves.toEqual([]);
  });

  it("reads the repo again when its repo could not be read before, then deletes the worktree", async () => {
    await bootFirst();
    await stoppedAt("removal", { repoRoot: null, failure: "repo-missing" });

    const reopened = await reopen();
    const outcome = reopened.settled(1);
    await reopened.archives.whenReady();

    await expect(outcome).resolves.toEqual({ outcome: "done" });
    expect(worktreePaths()).toEqual([]);
    await expect(reopened.runs.findAll()).resolves.toEqual([]);
  });

  it("turns the sessions off first when they failed to turn off before, then cleans", async () => {
    await bootFirst();
    await stoppedAt("teardown", { failure: "sessions" });
    const turnOffAll = vi.spyOn(SessionService.prototype, "turnOffAll");

    const reopened = await reopen();
    const outcome = reopened.settled(1);
    await reopened.archives.whenReady();
    const turnedOff = turnOffAll.mock.calls.map(([taskId]) => taskId);
    turnOffAll.mockRestore();

    await expect(outcome).resolves.toEqual({ outcome: "done" });
    expect(turnedOff).toContain(TASK);
    expect(worktreePaths()).toEqual([]);
    await expect(reopened.runs.findAll()).resolves.toEqual([]);
  });

  it("keeps the worktree and the run when the sessions fail to turn off again", async () => {
    await bootFirst();
    await stoppedAt("teardown", { failure: "sessions" });
    const turnOffAll = vi
      .spyOn(SessionService.prototype, "turnOffAll")
      .mockRejectedValue(new Error("boom"));

    const reopened = await reopen();
    await reopened.archives.whenReady();
    turnOffAll.mockRestore();

    expect(worktreePaths()).toEqual([WORKTREE]);
    await expect(reopened.runs.findAll()).resolves.toMatchObject([
      { taskId: TASK, step: "teardown", failure: "sessions" },
    ]);
    await expect(reopened.settled(1)).resolves.toEqual({ outcome: "failed" });
  });

  it("deletes the run of a task that was never archived, and leaves its worktree", async () => {
    await bootFirst();
    await stoppedAt("removal", { archived: false });

    const reopened = await reopen();
    await reopened.archives.whenReady();

    await expect(reopened.runs.findAll()).resolves.toEqual([]);
    expect(worktreePaths()).toEqual([WORKTREE]);
    await expect(reopened.listedIds()).resolves.toEqual([TASK]);
  });

  it("resumes the other archives when one of them cannot be read", async () => {
    await bootFirst();
    const unreadable = ArchiveRunAggregate.start({
      taskId: scriptTaskId(2),
      repoRoot: ROOT,
      at: new Date(first.clock.now().getTime() - 1000),
    });
    await first.runs.save(unreadable);
    await stoppedAt("removal");
    const isArchived = TaskService.prototype.isArchived;
    const archived = vi
      .spyOn(TaskService.prototype, "isArchived")
      .mockImplementation(function (this: TaskService, taskId) {
        return taskId === scriptTaskId(2)
          ? Promise.reject(new Error("boom"))
          : isArchived.call(this, taskId);
      });

    const reopened = await reopen();
    await reopened.archives.whenReady();
    await reopened.settled(1);
    archived.mockRestore();

    expect(worktreePaths()).toEqual([]);
    await expect(reopened.runs.findAll()).resolves.toMatchObject([
      { taskId: scriptTaskId(2), failure: null },
    ]);
  });

  it("writes the new failure when the resume fails again", async () => {
    await bootFirst();
    await first.git.unlockWorktree({ git: "", root: ROOT, path: WORKTREE });
    await first.git.lockWorktree({
      git: "",
      root: ROOT,
      path: WORKTREE,
      reason: "mine",
    });
    await stoppedAt("removal");

    const reopened = await reopen();
    await reopened.archives.whenReady();
    await reopened.settled(1);

    await expect(reopened.runs.findAll()).resolves.toMatchObject([
      { taskId: TASK, step: "removal", failure: "locked-by-other" },
    ]);
    await expect(reopened.settled(1)).resolves.toEqual({ outcome: "failed" });
  });
});

const SHIP = `steps:
  - skill: implement
  - skill: review
`;

const ASK = `steps:
  - skill: implement
  - ask: Who reviews this?
    id: ask
    fields:
      reviewer: { label: Reviewer, required: true }
  - skill: review
`;

describe("ArchiveService, on a task whose flow runs", () => {
  let bed: FlowBed;

  afterEach(async () => {
    await bed.module.close();
  });

  it("archives a task whose flow runs without a word of a failed step or an ended run, though the claude of the step ends", async () => {
    bed = await bootFlowArchives();
    bed.skillDisk.put(`${ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${ROOT}/.verdikt/flows`, [{ name: "ship", text: SHIP }]);
    const told: object[] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowRunEndedEvent, FlowStepFailedEvent))
      .subscribe((event) => told.push(event));
    const flows = bed.module.get(FlowService);
    const sessions = bed.module.get(SessionService);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK,
      prompt: "/ship add a button",
      session: firstSessionOf(TASK, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).placeOf(TASK),
      ).resolves.not.toBeNull();
    });
    const claude = await sessions.start(
      { sessionId: firstSessionIdOf(TASK) },
      () =>
        bed.module.get(ProcessService).start({
          owner: { kind: "session", id: firstSessionIdOf(TASK) },
          command: "claude",
          args: [],
          cwd: ROOT,
          env: {},
          afterExit: "reap",
        }),
    );
    const ended = claude.exited.then((exit) =>
      sessions.ended(firstSessionIdOf(TASK), exit),
    );

    await bed.commands.execute(new ArchiveTaskCommand({ taskId: TASK }));

    await ended;
    await expect(
      bed.queries.execute(new AwaitArchiveQuery({ taskId: TASK })),
    ).resolves.toEqual({ outcome: "done" });
    expect(told).toEqual([]);
    const [run] = await flows.taskRuns([TASK]);
    expect(run?.status).toBe("interrupted");
    expect(run?.steps.map(({ status }) => status)).toEqual(["interrupted"]);
  });

  async function shipped(prompt: string): Promise<string> {
    bed = await bootFlowArchives();
    const removeWorktree = bed.git.removeWorktree.bind(bed.git);
    vi.spyOn(bed.git, "removeWorktree").mockImplementation(async (input) => {
      bed.disk.dropFolder(input.path);
      return removeWorktree(input);
    });
    bed.skillDisk.put(`${ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "ask", text: ASK },
    ]);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK,
      prompt,
      session: firstSessionOf(TASK, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).placeOf(TASK),
      ).resolves.not.toBeNull();
    });
    const [run] = await bed.module.get(FlowService).taskRuns([TASK]);
    return run?.runId ?? "";
  }

  async function archivedThenRestored(): Promise<void> {
    await bed.commands.execute(new ArchiveTaskCommand({ taskId: TASK }));
    await expect(
      bed.queries.execute(new AwaitArchiveQuery({ taskId: TASK })),
    ).resolves.toEqual({ outcome: "done" });
    await bed.commands.execute(new RestoreTaskCommand({ taskId: TASK }));
    await expect(
      bed.queries.execute(new AwaitRestoreQuery({ taskId: TASK })),
    ).resolves.toMatchObject({ outcome: "done" });
  }

  it("asks the same question once the task is restored, and its answer leads the flow on", async () => {
    const runId = await shipped("/ask a button");
    const flows = bed.module.get(FlowService);
    await flows.next({ sessionId: firstSessionIdOf(TASK), fromStep: 0 });
    const [before] = await flows.taskRuns([TASK]);
    expect(before?.status).toBe("suspended");

    await archivedThenRestored();

    const [after] = await flows.taskRuns([TASK]);
    expect(after).toEqual(before);
    await expect(
      answerStepOf(bed.module, {
        runId,
        seq: 1,
        answer: "ok",
        fields: { reviewer: "Ada" },
      }),
    ).resolves.toBe(true);
    const [on] = await flows.taskRuns([TASK]);
    expect(on?.steps.map(({ status }) => status)).toEqual([
      "success",
      "success",
      "running",
    ]);
  });

  it("starts nothing by itself once restored: the step that worked is interrupted, and Retry plays it again", async () => {
    const runId = await shipped("/ship a button");
    const sessions = bed.module.get(SessionService);

    await archivedThenRestored();

    const flows = bed.module.get(FlowService);
    const [run] = await flows.taskRuns([TASK]);
    expect(run?.steps.map(({ status }) => status)).toEqual(["interrupted"]);
    expect((await sessions.forTasks([TASK])).get(TASK)).toMatchObject([
      { state: "off" },
    ]);
    await expect(flows.rerunStep({ runId, seq: 0 })).resolves.not.toBeNull();
    const [again] = await flows.taskRuns([TASK]);
    expect(again?.steps.map(({ status }) => status)).toEqual(["running"]);
  });

  it("keeps canceled a run an earlier archive canceled", async () => {
    const runId = await shipped("/ship a button");
    const flows = bed.module.get(FlowService);
    await stopRunOf(bed.module, runId);

    await archivedThenRestored();

    const [run] = await flows.taskRuns([TASK]);
    expect(run?.status).toBe("canceled");
  });

  it("refuses an answer until the worktree is back, and leaves the question open", async () => {
    const runId = await shipped("/ask a button");
    const flows = bed.module.get(FlowService);
    await flows.next({ sessionId: firstSessionIdOf(TASK), fromStep: 0 });
    await bed.commands.execute(new ArchiveTaskCommand({ taskId: TASK }));
    await bed.queries.execute(new AwaitArchiveQuery({ taskId: TASK }));
    const worktrees = bed.module.get(WorktreeService);
    const gate = Promise.withResolvers<void>();
    const recreate = worktrees.recreate.bind(worktrees);
    vi.spyOn(worktrees, "recreate").mockImplementation(async (input) => {
      await gate.promise;
      return recreate(input);
    });
    await bed.commands.execute(new RestoreTaskCommand({ taskId: TASK }));

    await expect(
      answerStepOf(bed.module, {
        runId,
        seq: 1,
        answer: "ok",
        fields: { reviewer: "Ada" },
      }),
    ).rejects.toMatchObject({ code: "FLOW.WORKTREE_NOT_BACK" });

    gate.resolve();
    await bed.queries.execute(new AwaitRestoreQuery({ taskId: TASK }));
    const [run] = await flows.taskRuns([TASK]);
    expect(run?.status).toBe("suspended");
  });

  it("archives and restores a task whose flow runs in the checkout, and leaves its folder as it is", async () => {
    bed = await bootFlowArchives();
    bed.skillDisk.put(`${ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${ROOT}/.verdikt/flows`, [
      { name: "tidy", text: "task: false\nsteps:\n  - skill: implement\n" },
    ]);
    const removed = vi.spyOn(bed.git, "removeWorktree");
    const made = vi.spyOn(bed.git, "addWorktree");
    const copied = vi.spyOn(bed.git, "snapshot");
    const written = vi.spyOn(bed.git, "writeTree");
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK,
      prompt: "/tidy the readme",
      session: firstSessionOf(TASK),
    });

    await bed.commands.execute(new ArchiveTaskCommand({ taskId: TASK }));

    await expect(
      bed.queries.execute(new AwaitArchiveQuery({ taskId: TASK })),
    ).resolves.toEqual({ outcome: "done" });
    await expect(archivedTasks(bed)).resolves.toMatchObject([
      { id: TASK, onCheckout: true },
    ]);

    await bed.commands.execute(new RestoreTaskCommand({ taskId: TASK }));

    await expect(
      bed.queries.execute(new AwaitRestoreQuery({ taskId: TASK })),
    ).resolves.toMatchObject({ outcome: "done", path: ROOT });
    expect(removed).not.toHaveBeenCalled();
    expect(made).not.toHaveBeenCalled();
    expect(copied).not.toHaveBeenCalled();
    expect(written).not.toHaveBeenCalled();
  });
});
