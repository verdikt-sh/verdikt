import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RestoreRunAggregate } from "@repo/core/modules/archive/domain/restore-run/restore-run.aggregate";
import type { RestoreStep } from "@repo/core/modules/archive/domain/restore-run/restore-run.types";
import { ArchiveRunService } from "@repo/core/modules/archive/services/archive-run/archive-run.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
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
import { afterEach, describe, expect, it, vi } from "vitest";

const TASK = scriptTaskId(1);
const TEARDOWN_MS = 200;
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/fix-the-login`;

describe("RestoreService.settled", () => {
  let bed: ArchiveBed;

  afterEach(async () => {
    await bed.module.close();
  });

  it("forgets the outcome of the last restore once a new one starts", async () => {
    bed = await bootArchives({ teardownMs: TEARDOWN_MS });
    await bed.createTask({ index: 1, title: "Fix the login" });
    const worktrees = bed.module.get(WorktreeService);
    await vi.waitFor(async () => {
      await expect(worktrees.placeOf(TASK)).resolves.not.toBeNull();
    });
    await bed.archive(1);
    await bed.settled(1);
    vi.spyOn(worktrees, "recreate").mockResolvedValueOnce({
      kind: "locked-by-other",
    });
    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      step: "worktree",
    });
    vi.spyOn(bed.module.get(TaskService), "restore").mockRejectedValueOnce(
      new Error("the database is locked"),
    );

    await expect(bed.restore(1)).rejects.toThrow("the database is locked");

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "none",
      conflict: null,
    });
  });
});

describe("RestoreService.load after a stop", () => {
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

  async function stoppedAt(step: RestoreStep): Promise<void> {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-restore-")));
    first = await bootArchives(options());
    bed = first;
    await first.createTask({ index: 1, title: "Fix the login" });
    await vi.waitFor(async () => {
      await expect(
        first.module.get(WorktreeService).placeOf(TASK),
      ).resolves.not.toBeNull();
    });
    const run = RestoreRunAggregate.start({
      kind: "task",
      base: null,
      taskId: TASK,
      sessionId: null,
      at: first.clock.now(),
    });
    run.advance(step, first.clock.now());
    await first.restoreRuns.save(run);
    await first.module.close();
    bed = await reopenArchives(first, options());
    await bed.archives.whenReady();
  }

  it.each<RestoreStep>(["worktree", "documents"])(
    "fails a restore stopped at %s as interrupted, and replays nothing",
    async (step) => {
      await stoppedAt(step);

      await expect(bed.restoreRuns.findAll()).resolves.toMatchObject([
        { step, failure: { cause: "interrupted", detail: null } },
      ]);
      await expect(bed.restoreSettled(1)).resolves.toEqual({
        outcome: "failed",
        conflict: null,
        step,
      });
    },
  );

  it.each<RestoreStep>(["launch", "resume"])(
    "forgets a restore stopped at %s, and replays nothing",
    async (step) => {
      await stoppedAt(step);

      await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
      await expect(bed.restoreSettled(1)).resolves.toEqual({
        outcome: "none",
        conflict: null,
      });
    },
  );

  it("fails an interrupted restore of a worktree as interrupted, and keeps its kind and base", async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-restore-")));
    first = await bootArchives(options());
    bed = first;
    await first.restoreRuns.save(
      RestoreRunAggregate.start({
        kind: "new-worktree",
        base: "main",
        taskId: TASK,
        sessionId: null,
        at: first.clock.now(),
      }),
    );
    await first.module.close();

    bed = await reopenArchives(first, options());
    await bed.archives.whenReady();

    await expect(bed.restoreRun(1)).resolves.toMatchObject({
      run: {
        kind: "new-worktree",
        step: "worktree",
        failure: { cause: "interrupted" },
        worktree: { base: "main" },
      },
    });
  });

  it("keeps a failed restore as it was", async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-restore-")));
    first = await bootArchives(options());
    bed = first;
    const run = RestoreRunAggregate.start({
      kind: "task",
      base: null,
      taskId: TASK,
      sessionId: null,
      at: first.clock.now(),
    });
    run.fail({ cause: "locked-by-other", detail: null }, first.clock.now());
    await first.restoreRuns.save(run);
    await first.module.close();

    bed = await reopenArchives(first, options());
    await bed.archives.whenReady();

    await expect(bed.restoreRuns.findAll()).resolves.toMatchObject([
      { step: "worktree", failure: { cause: "locked-by-other" } },
    ]);
  });
});

describe("RestoreService.startWorktree", () => {
  let bed: ArchiveBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function missingWorktree(): Promise<WorktreeService> {
    bed = await bootArchives({ teardownMs: TEARDOWN_MS });
    await bed.createTask({ index: 1, title: "Fix the login" });
    const worktrees = bed.module.get(WorktreeService);
    await vi.waitFor(async () => {
      await expect(worktrees.placeOf(TASK)).resolves.not.toBeNull();
    });
    bed.disk.dropFolder(WORKTREE);
    bed.git.dropFolder(WORKTREE);
    return worktrees;
  }

  it("runs one restore when the worktree is asked back twice at once", async () => {
    const worktrees = await missingWorktree();
    const recreate = vi.spyOn(worktrees, "recreate");

    await Promise.all([
      bed.restoreWorktree(1, "kept"),
      bed.restoreWorktree(1, "kept"),
    ]);

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
    });
    expect(recreate).toHaveBeenCalledTimes(1);
    await expect(bed.worktreePresence(1)).resolves.toEqual({
      kind: "present",
    });
  });

  it("refuses the worktree of an archived task", async () => {
    await missingWorktree();
    await bed.archive(1);
    await bed.settled(1);

    await expect(bed.restoreWorktree(1, "kept")).rejects.toThrow(
      "the task is archived",
    );
    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
  });

  it("starts nothing while the folder is there", async () => {
    bed = await bootArchives({ teardownMs: TEARDOWN_MS });
    await bed.createTask({ index: 1, title: "Fix the login" });
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).placeOf(TASK),
      ).resolves.not.toBeNull();
    });

    await expect(bed.restoreWorktree(1, "kept")).resolves.toMatchObject({
      task: { id: TASK },
    });

    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
  });

  it("turns the task off and waits for its teardown before the worktree comes back", async () => {
    const worktrees = await missingWorktree();
    await bed.turnTask({ index: 1, state: "on" });
    const teardown = Promise.withResolvers<undefined>();
    vi.spyOn(
      bed.module.get(ArchiveRunService),
      "teardownSettled",
    ).mockReturnValueOnce(teardown.promise);
    const recreate = vi.spyOn(worktrees, "recreate");

    await bed.restoreWorktree(1, "kept");

    await expect(bed.module.get(TaskService).stateOf(TASK)).resolves.toBe(
      "off",
    );
    await expect(bed.restoreRun(1)).resolves.toMatchObject({
      run: { kind: "worktree", step: "worktree", failure: null },
    });
    expect(recreate).not.toHaveBeenCalled();
    teardown.resolve(undefined);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
    });
    expect(recreate).toHaveBeenCalledTimes(1);
  });

  it("brings the worktree back once the teardown ended or was stopped at its bound", async () => {
    const worktrees = await missingWorktree();
    const teardown = Promise.withResolvers<"stopped">();
    const wait = vi
      .spyOn(bed.module.get(ScriptService), "teardownEnded")
      .mockReturnValueOnce(teardown.promise);
    const recreate = vi.spyOn(worktrees, "recreate");

    await bed.restoreWorktree(1, "kept");
    await vi.waitFor(() => {
      expect(wait).toHaveBeenCalledTimes(1);
    });
    expect(recreate).not.toHaveBeenCalled();
    teardown.resolve("stopped");

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
    });
    expect(recreate).toHaveBeenCalledTimes(1);
  });

  it("forgets the run when the task cannot be turned off", async () => {
    await missingWorktree();
    vi.spyOn(bed.module.get(TaskService), "turnOff").mockRejectedValueOnce(
      new Error("the database is locked"),
    );

    await expect(bed.restoreWorktree(1, "kept")).rejects.toThrow(
      "the database is locked",
    );

    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
  });

  it("starts a failed run again as the other kind, with the base it starts from", async () => {
    const worktrees = await missingWorktree();
    const branch = (await worktrees.forTasks([TASK])).get(TASK)?.branch ?? "";
    bed.git.dropBranch("/code/platform", branch);
    await bed.restoreWorktree(1, "kept");
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      step: "worktree",
    });
    await expect(bed.restoreRun(1)).resolves.toMatchObject({
      run: { kind: "worktree", worktree: { base: null } },
    });

    const teardown = Promise.withResolvers<undefined>();
    vi.spyOn(
      bed.module.get(ArchiveRunService),
      "teardownSettled",
    ).mockReturnValueOnce(teardown.promise);

    await bed.restoreWorktree(1, "new-from-base");

    await vi.waitFor(async () => {
      await expect(bed.restoreRun(1)).resolves.toMatchObject({
        run: {
          kind: "new-worktree",
          failure: null,
          worktree: { branch, base: "main" },
        },
      });
    });
    teardown.resolve(undefined);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
    });
  });
});

describe("RestoreService with a live run no runner holds", () => {
  let bed: ArchiveBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function missingWorktree(): Promise<WorktreeService> {
    bed = await bootArchives({ teardownMs: TEARDOWN_MS });
    await bed.createTask({ index: 1, title: "Fix the login" });
    const worktrees = bed.module.get(WorktreeService);
    await vi.waitFor(async () => {
      await expect(worktrees.placeOf(TASK)).resolves.not.toBeNull();
    });
    bed.disk.dropFolder(WORKTREE);
    bed.git.dropFolder(WORKTREE);
    return worktrees;
  }

  async function orphan(): Promise<void> {
    await bed.restoreRuns.save(
      RestoreRunAggregate.start({
        kind: "worktree",
        base: null,
        taskId: TASK,
        sessionId: null,
        at: bed.clock.now(),
      }),
    );
  }

  const INTERRUPTED = {
    step: "worktree",
    failure: { cause: "interrupted", detail: null },
  };

  it("answers settled with the run failed as interrupted", async () => {
    await missingWorktree();
    await orphan();

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      step: "worktree",
    });
    await expect(bed.restoreRuns.findAll()).resolves.toMatchObject([
      INTERRUPTED,
    ]);
  });

  it("shows the run failed as interrupted", async () => {
    await missingWorktree();
    await orphan();

    await expect(bed.restoreRun(1)).resolves.toMatchObject({
      run: { failure: { cause: "interrupted", detail: null } },
    });
  });

  it("tells the worktree is missing, and fails the run as interrupted", async () => {
    await missingWorktree();
    await orphan();

    await expect(bed.worktreePresence(1)).resolves.not.toEqual({
      kind: "present",
    });
    await expect(bed.restoreRuns.findAll()).resolves.toMatchObject([
      INTERRUPTED,
    ]);
  });

  it("starts the restore again when it is asked", async () => {
    const worktrees = await missingWorktree();
    await orphan();
    const recreate = vi.spyOn(worktrees, "recreate");

    await bed.restoreWorktree(1, "kept");

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
    });
    expect(recreate).toHaveBeenCalledTimes(1);
  });

  it("never takes a run it has just written, while the task turns off, for one no runner holds", async () => {
    await missingWorktree();
    const tasks = bed.module.get(TaskService);
    const turnOff = tasks.turnOff.bind(tasks);
    const held = Promise.withResolvers<undefined>();
    vi.spyOn(tasks, "turnOff").mockImplementationOnce(async (taskId) => {
      await held.promise;
      return turnOff(taskId);
    });

    const restored = bed.restoreWorktree(1, "kept");
    await vi.waitFor(async () => {
      await expect(bed.restoreRuns.findAll()).resolves.toHaveLength(1);
    });
    await expect(bed.worktreePresence(1)).resolves.toEqual({
      kind: "present",
    });
    await expect(bed.restoreRun(1)).resolves.not.toMatchObject({
      run: { failure: { cause: "interrupted" } },
    });
    held.resolve(undefined);
    await restored;

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
    });
  });

  it("lets go of the task when the restore cannot start", async () => {
    await missingWorktree();
    vi.spyOn(bed.module.get(TaskService), "turnOff").mockRejectedValueOnce(
      new Error("the database is locked"),
    );
    await expect(bed.restoreWorktree(1, "kept")).rejects.toThrow(
      "the database is locked",
    );
    await orphan();

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      step: "worktree",
    });
  });
});
