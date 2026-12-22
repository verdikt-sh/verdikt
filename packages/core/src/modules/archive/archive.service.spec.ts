import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  ArchiveRunAggregate,
  type ArchiveStep,
} from "@repo/core/modules/archive/domain/archive-run/archive-run.aggregate";
import { PortService } from "@repo/core/modules/port/port.service";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import type { ScriptName } from "@repo/core/modules/script/script.config";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskPanelService } from "@repo/core/modules/task-panel/task-panel.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type ArchiveBed,
  type ArchiveReopenedBed,
  bootArchives,
  reopenArchives,
} from "@repo/core/test-utils/archive-run-testing";
import {
  fileDatabase,
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import {
  FAKE_GIT,
  FAKE_HEAD,
  firstSessionIdOf,
  retryWorktree,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const TASK = scriptTaskId(1);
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

  it("drops the run refs of the archived task with its worktree, and only those", async () => {
    await boot();
    await readyTask();
    await readyTask(2, "Fix the logout");
    for (const index of [1, 2]) {
      const place = await bed.module
        .get(WorktreeService)
        .placeOf(scriptTaskId(index));
      const at = { git: FAKE_GIT, root: place?.path ?? "" };
      const commit = await bed.git.snapshot({
        ...at,
        parent: FAKE_HEAD,
        message: "start",
      });
      await bed.git.setRef({
        ...at,
        ref: `refs/verdikt/runs/${scriptTaskId(index)}/r1/try/start`,
        commit: commit ?? "",
      });
    }

    await archive();

    await expect(settled()).resolves.toEqual({ outcome: "done" });
    expect(bed.git.refsOf(ROOT)).toEqual([
      `refs/verdikt/runs/${scriptTaskId(2)}/r1/try/start`,
    ]);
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
