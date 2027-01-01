import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { ArchiveRunRepository } from "@repo/core/modules/archive/database/archive-run/archive-run.repository";
import { RestoreRunRepository } from "@repo/core/modules/archive/database/restore-run/restore-run.repository";
import { RestoreRunAggregate } from "@repo/core/modules/archive/domain/restore-run/restore-run.aggregate";
import type { RestoreStep } from "@repo/core/modules/archive/domain/restore-run/restore-run.types";
import { ArchiveRunService } from "@repo/core/modules/archive/services/archive-run/archive-run.service";
import { RestoreRunService } from "@repo/core/modules/archive/services/restore-run/restore-run.service";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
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

function dropFoldersWithTheirWorktree({ git, disk }: ArchiveBed): void {
  const removeWorktree = git.removeWorktree.bind(git);
  vi.spyOn(git, "removeWorktree").mockImplementation(async (input) => {
    const removal = await removeWorktree(input);
    disk.dropFolder(input.path);
    return removal;
  });
}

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
      lostDocuments: [],
      step: "worktree",
    });
    vi.spyOn(bed.module.get(TaskService), "restore").mockRejectedValueOnce(
      new Error("the database is locked"),
    );

    await expect(bed.restore(1)).rejects.toThrow("the database is locked");

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "none",
      conflict: null,
      lostDocuments: [],
    });
  });
});

describe("RestoreService.snapshot", () => {
  let bed: ArchiveBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function archived(): Promise<void> {
    bed = await bootArchives({ teardownMs: TEARDOWN_MS });
    dropFoldersWithTheirWorktree(bed);
    await bed.createTask({ index: 1, title: "Fix the login" });
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).placeOf(TASK),
      ).resolves.not.toBeNull();
    });
    await bed.archive(1);
    await bed.settled(1);
  }

  it("shows a restore as interrupted when its failure could not be written", async () => {
    await archived();
    vi.spyOn(
      bed.module.get(WorktreeService),
      "recreate",
    ).mockImplementationOnce(() => {
      vi.spyOn(bed.restoreRuns, "save").mockRejectedValueOnce(
        new Error("the database is locked"),
      );
      return Promise.resolve({ kind: "locked-by-other" });
    });
    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      lostDocuments: [],
      step: "worktree",
    });

    await expect(bed.restoreRun(1)).resolves.toMatchObject({
      run: { step: "worktree", failure: { cause: "interrupted" } },
    });
  });

  it("shows the step of a restore under way, and does not fail it", async () => {
    await archived();
    const worktrees = bed.module.get(WorktreeService);
    const recreate = worktrees.recreate.bind(worktrees);
    const held = Promise.withResolvers<undefined>();
    const calls = vi
      .spyOn(worktrees, "recreate")
      .mockImplementationOnce(async (input) => {
        await held.promise;
        return recreate(input);
      });
    await bed.restore(1);
    await vi.waitFor(() => {
      expect(calls).toHaveBeenCalledTimes(1);
    });

    await expect(bed.restoreRun(1)).resolves.toMatchObject({
      run: { step: "worktree", failure: null },
    });

    held.resolve(undefined);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });
  });

  it("lets go of the task once its restore is done", async () => {
    await archived();
    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });
    await bed.restoreRuns.save(
      RestoreRunAggregate.start({
        kind: "task",
        base: null,
        taskId: TASK,
        sessionId: null,
        at: bed.clock.now(),
      }),
    );

    await bed.worktreePresence(1);
    await bed.restore(1);

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });
    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
  });

  it("answers none for the restore of a task archived since", async () => {
    await archived();
    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });

    await bed.archive(1);

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "none",
      conflict: null,
      lostDocuments: [],
    });
  });
});

describe("RestoreService.stop by an archive", () => {
  const FOLDER = `${WORKTREE}/.verdikt/tasks/fix-the-login`;
  let bed: ArchiveBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function archivedWithAPlan(): Promise<void> {
    bed = await bootArchives({ teardownMs: TEARDOWN_MS });
    dropFoldersWithTheirWorktree(bed);
    await bed.createTask({ index: 1, title: "Fix the login" });
    await vi.waitFor(() => {
      expect(bed.disk.files.get(`${FOLDER}/task.md`)).toBeDefined();
    });
    write("plan.md", "The plan");
    await archived();
  }

  function write(name: string, content: string): void {
    bed.disk.writeFile({ path: `${FOLDER}/${name}`, content });
  }

  async function archived(): Promise<void> {
    await bed.archive(1);
    await expect(bed.settled(1)).resolves.toEqual({ outcome: "done" });
  }

  async function keptPaths(): Promise<string[] | undefined> {
    return (await bed.disk.keptDocuments(TASK))?.map((path) =>
      path.slice(path.lastIndexOf("/") + 1),
    );
  }

  it.each(["worktree", "documents"] as const)(
    "keeps the documents a restore failed at %s had not put back, with those written since",
    async (step) => {
      await archivedWithAPlan();
      const worktrees = bed.module.get(WorktreeService);
      if (step === "worktree") {
        vi.spyOn(worktrees, "recreate").mockResolvedValueOnce({
          kind: "timed-out",
        });
      } else {
        vi.spyOn(worktrees, "putBackDocuments").mockRejectedValueOnce(
          new Error("the kept copy cannot be read"),
        );
      }
      await bed.restore(1);
      await expect(bed.restoreSettled(1)).resolves.toEqual({
        outcome: "failed",
        conflict: null,
        lostDocuments: [],
        step,
      });
      write("notes.md", "The notes");

      await archived();

      await expect(keptPaths()).resolves.toEqual([
        "notes.md",
        "plan.md",
        "task.md",
      ]);
    },
  );

  it("archives only once the step a restore is in has ended", async () => {
    await archivedWithAPlan();
    const worktrees = bed.module.get(WorktreeService);
    const recreate = worktrees.recreate.bind(worktrees);
    const remove = worktrees.remove.bind(worktrees);
    const reached = Promise.withResolvers<undefined>();
    const held = Promise.withResolvers<undefined>();
    const order: string[] = [];
    vi.spyOn(worktrees, "recreate").mockImplementationOnce(async (input) => {
      reached.resolve(undefined);
      await held.promise;
      const recreation = await recreate(input);
      order.push("recreated");
      return recreation;
    });
    vi.spyOn(worktrees, "remove").mockImplementationOnce((input) => {
      order.push("removed");
      return remove(input);
    });
    await bed.restore(1);
    await reached.promise;

    const archiving = bed.archive(1);
    await delay(50);
    held.resolve(undefined);
    await archiving;

    await expect(bed.settled(1)).resolves.toEqual({ outcome: "done" });
    expect(order).toEqual(["recreated", "removed"]);
  });

  it("puts nothing back in a worktree the cleanup before the restore still holds", async () => {
    await archivedWithAPlan();
    await bed.restore(1);
    await bed.restoreSettled(1);
    bed.disk.files.delete(`${FOLDER}/plan.md`);
    const worktrees = bed.module.get(WorktreeService);
    const remove = worktrees.remove.bind(worktrees);
    const reached = Promise.withResolvers<undefined>();
    const held = Promise.withResolvers<undefined>();
    vi.spyOn(worktrees, "remove").mockImplementationOnce(async (input) => {
      reached.resolve(undefined);
      await held.promise;
      return remove(input);
    });
    const putBack = vi.spyOn(worktrees, "putBackDocuments");
    await bed.archive(1);
    await reached.promise;
    await bed.restore(1);
    await delay(50);

    await bed.archive(1);

    expect(putBack).not.toHaveBeenCalled();
    held.resolve(undefined);
    await expect(bed.settled(1)).resolves.toEqual({ outcome: "done" });
    await expect(keptPaths()).resolves.toEqual(["task.md"]);
  });

  it("puts nothing back in the worktree of a task that never left the archive", async () => {
    await archivedWithAPlan();
    await bed.restore(1);
    await bed.restoreSettled(1);
    vi.spyOn(bed.module.get(WorktreeService), "remove").mockResolvedValueOnce({
      git: "registered",
      disk: "present",
      stopped: "timed-out",
    });
    await bed.archive(1);
    await expect(bed.settled(1)).resolves.toEqual({ outcome: "failed" });
    bed.disk.files.delete(`${FOLDER}/plan.md`);
    await bed.restoreRuns.save(
      RestoreRunAggregate.start({
        kind: "task",
        base: null,
        taskId: TASK,
        sessionId: null,
        at: bed.clock.now(),
      }),
    );

    await bed.archive(1);

    expect(bed.disk.files.has(`${FOLDER}/plan.md`)).toBe(false);
    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
  });

  it("keeps no document erased since a restore that had put them all back", async () => {
    await archivedWithAPlan();
    vi.spyOn(bed.module.get(TaskService), "turnOn").mockRejectedValueOnce(
      new Error("the task cannot turn on"),
    );
    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      lostDocuments: [],
      step: "launch",
    });
    bed.disk.files.delete(`${FOLDER}/plan.md`);

    await archived();

    await expect(keptPaths()).resolves.toEqual(["task.md"]);
  });

  it("fails at the documents while one of them cannot be written, archives nothing meanwhile, and puts it back once it can", async () => {
    await archivedWithAPlan();
    bed.disk.lock(`${FOLDER}/plan.md`);

    await bed.restore(1);

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      lostDocuments: [],
      step: "documents",
    });
    await expect(bed.archive(1)).rejects.toThrow("not all back");
    await expect(bed.module.get(TaskService).isArchived(TASK)).resolves.toBe(
      false,
    );
    await expect(keptPaths()).resolves.toEqual(["plan.md", "task.md"]);
    bed.disk.unlock(`${FOLDER}/plan.md`);
    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });
    expect(bed.disk.files.get(`${FOLDER}/plan.md`)).toBe("The plan");
  });

  it("writes no task.md from the prompt in place of the kept one it could not write", async () => {
    await archivedWithAPlan();
    bed.disk.lock(`${FOLDER}/task.md`);

    await bed.restore(1);
    await bed.restoreSettled(1);

    expect(bed.disk.files.has(`${FOLDER}/task.md`)).toBe(false);
  });

  it.each(["files/.verdikt/tasks/fix-the-login/plan.md", "manifest.json"])(
    "sets aside a kept copy whose %s stays unreadable, and archives what is on the disk",
    async (unread) => {
      await archivedWithAPlan();
      const kept = "/fake/app-data/archived-documents";
      bed.disk.lock(`${kept}/${TASK}/${unread}`);
      await bed.restore(1);
      await expect(bed.restoreSettled(1)).resolves.toEqual({
        outcome: "failed",
        conflict: null,
        lostDocuments: [],
        step: "documents",
      });
      write("notes.md", "The notes");

      await archived();
      bed.disk.unlock(`${kept}/${TASK}/${unread}`);

      await expect(keptPaths()).resolves.toContain("notes.md");
      const plans = [...bed.disk.files].filter(
        ([path]) => path.startsWith(kept) && path.endsWith("/plan.md"),
      );
      expect(plans.map(([, content]) => content)).toEqual(["The plan"]);
      await bed.restore(1);
      await expect(bed.restoreSettled(1)).resolves.toMatchObject({
        outcome: "done",
      });
      expect(bed.disk.files.get(`${FOLDER}/notes.md`)).toBe("The notes");
    },
  );

  it("does not archive a task whose documents could not be put back, and keeps their copy", async () => {
    await archivedWithAPlan();
    vi.spyOn(
      bed.module.get(WorktreeService),
      "putBackDocuments",
    ).mockRejectedValue(new Error("the kept copy cannot be read"));
    await bed.restore(1);
    await bed.restoreSettled(1);
    write("notes.md", "The notes");

    await expect(bed.archive(1)).rejects.toThrow(
      "the kept copy cannot be read",
    );

    await expect(bed.module.get(TaskService).isArchived(TASK)).resolves.toBe(
      false,
    );
    await expect(keptPaths()).resolves.toEqual(["plan.md", "task.md"]);
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      lostDocuments: [],
      step: "documents",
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

  async function cutAt(step: RestoreStep): Promise<void> {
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
  }

  async function stoppedAt(step: RestoreStep): Promise<void> {
    await cutAt(step);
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
        lostDocuments: [],
        step,
      });
    },
  );

  it.each([
    ["archive", ArchiveRunRepository],
    ["restore", RestoreRunRepository],
  ])(
    "fails a cut restore as interrupted, and starts it again, when the start could not read the %s runs",
    async (_name, repository) => {
      vi.spyOn(repository.prototype, "findAll")
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(new Error("the database is locked"));

      await stoppedAt("worktree");

      await expect(bed.restoreSettled(1)).resolves.toEqual({
        outcome: "failed",
        conflict: null,
        lostDocuments: [],
        step: "worktree",
      });
      await bed.restore(1);
      await expect(bed.restoreSettled(1)).resolves.toMatchObject({
        outcome: "done",
      });
    },
  );

  it("leaves a restore cut at launch to the start, when the worktree is asked for while it still reads the runs", async () => {
    const read = Promise.withResolvers<undefined>();
    const findAll = RestoreRunRepository.prototype.findAll;
    vi.spyOn(RestoreRunRepository.prototype, "findAll")
      .mockResolvedValueOnce([])
      .mockImplementationOnce(async function (this: RestoreRunRepository) {
        await read.promise;
        return findAll.call(this);
      });
    await cutAt("launch");
    first.disk.dropFolder(WORKTREE);

    await expect(bed.worktreePresence(1)).resolves.toEqual({
      kind: "present",
    });
    read.resolve(undefined);
    await bed.archives.whenReady();

    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "none",
      conflict: null,
      lostDocuments: [],
    });
  });

  it.each<RestoreStep>(["launch", "resume"])(
    "forgets a restore stopped at %s, and replays nothing",
    async (step) => {
      await stoppedAt(step);

      await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
      await expect(bed.restoreSettled(1)).resolves.toEqual({
        outcome: "none",
        conflict: null,
        lostDocuments: [],
      });
    },
  );

  it.each(["worktree", "documents"] as const)(
    "goes no further than %s once the app stops, and reads interrupted at the next start",
    async (step) => {
      top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-restore-")));
      first = await bootArchives(options());
      bed = first;
      dropFoldersWithTheirWorktree(first);
      await first.createTask({ index: 1, title: "Fix the login" });
      const worktrees = first.module.get(WorktreeService);
      await vi.waitFor(async () => {
        await expect(worktrees.placeOf(TASK)).resolves.not.toBeNull();
      });
      await first.archive(1);
      await first.settled(1);
      const reached = Promise.withResolvers<undefined>();
      const stopped = Promise.withResolvers<undefined>();
      const runner = first.module.get(RestoreRunService);
      const shutDown = runner.beforeApplicationShutdown.bind(runner);
      vi.spyOn(runner, "beforeApplicationShutdown").mockImplementation(() => {
        shutDown();
        stopped.resolve(undefined);
      });
      const recreate = worktrees.recreate.bind(worktrees);
      const putBack = worktrees.putBackDocuments.bind(worktrees);
      const holds = async (at: typeof step): Promise<void> => {
        if (at === step) {
          reached.resolve(undefined);
          await stopped.promise;
        }
      };
      vi.spyOn(worktrees, "recreate").mockImplementation(async (input) => {
        await holds("worktree");
        return recreate(input);
      });
      vi.spyOn(worktrees, "putBackDocuments").mockImplementation(
        async (taskId) => {
          await holds("documents");
          return putBack(taskId);
        },
      );
      const turnOn = vi.spyOn(first.module.get(TaskService), "turnOn");
      await first.restore(1);
      const outcome = first.restoreSettled(1);
      await reached.promise;

      await first.module.close();

      await expect(outcome).resolves.toEqual({
        outcome: "none",
        conflict: null,
        lostDocuments: [],
      });
      expect(turnOn).not.toHaveBeenCalled();
      bed = await reopenArchives(first, options());
      await expect(bed.restoreSettled(1)).resolves.toEqual({
        outcome: "failed",
        conflict: null,
        lostDocuments: [],
        step,
      });
      await expect(bed.restoreRuns.findAll()).resolves.toMatchObject([
        { failure: { cause: "interrupted" } },
      ]);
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
      lostDocuments: [],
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
      lostDocuments: [],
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
      lostDocuments: [],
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

  it.each([
    ["repo-missing", new RepoGoneException("no repo has this id")],
    ["unknown", new Error("the database is locked")],
  ])("fails as %s when its repo cannot be read", async (cause, error) => {
    await missingWorktree();
    vi.spyOn(bed.module.get(RepoService), "get").mockRejectedValue(error);

    await bed.restoreWorktree(1, "kept");

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      lostDocuments: [],
      step: "worktree",
    });
    await expect(bed.restoreRuns.findAll()).resolves.toMatchObject([
      { failure: { cause, detail: null } },
    ]);
  });

  it("shows no failure of a run it forgot because the task cannot be turned off", async () => {
    const worktrees = await missingWorktree();
    vi.spyOn(worktrees, "putBackDocuments").mockRejectedValueOnce(
      new Error("the kept copy cannot be read"),
    );
    await bed.restoreWorktree(1, "kept");
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      lostDocuments: [],
      step: "documents",
    });
    vi.spyOn(bed.module.get(TaskService), "turnOff").mockRejectedValueOnce(
      new Error("the database is locked"),
    );

    await expect(bed.restoreWorktree(1, "kept")).rejects.toThrow(
      "the database is locked",
    );

    await expect(bed.restoreRun(1)).resolves.toMatchObject({ run: null });
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "none",
      conflict: null,
      lostDocuments: [],
    });
  });

  it("starts a failed run again as the other kind, with the base it starts from", async () => {
    const worktrees = await missingWorktree();
    const branch = (await worktrees.forTasks([TASK])).get(TASK)?.branch ?? "";
    bed.git.dropBranch("/code/platform", branch);
    await bed.restoreWorktree(1, "kept");
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      lostDocuments: [],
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
      lostDocuments: [],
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
      lostDocuments: [],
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
      lostDocuments: [],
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
      lostDocuments: [],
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
      lostDocuments: [],
      step: "worktree",
    });
  });
});
