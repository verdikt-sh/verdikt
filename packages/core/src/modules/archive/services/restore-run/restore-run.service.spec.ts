import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { ArchiveRunAggregate } from "@repo/core/modules/archive/domain/archive-run/archive-run.aggregate";
import type { RestoreRunResponseDto } from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.response.dto";
import { RestoreWatchService } from "@repo/core/modules/archive/services/restore-run/restore-watch.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { ScriptName } from "@repo/core/modules/script/script.config";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { StorageMoveService } from "@repo/core/modules/storage-move/storage-move.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  type WorktreeRecreation,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";
import {
  type ArchiveBed,
  bootArchives,
  bootRealArchives,
  type RealArchiveBed,
} from "@repo/core/test-utils/archive-run-testing";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  fakeScriptsOf,
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const TASK = scriptTaskId(1);
const SLUG = "fix-the-login";
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/${SLUG}`;
const SHOWN = `~/Verdikt/worktrees/platform/${SLUG}`;
const LAUNCH = "#!/bin/sh\npnpm dev &\n";
const TEARDOWN = "#!/bin/sh\ndocker compose down\n";
const FIRST_PID = 5000;
const TEARDOWN_MS = 200;
const EXITED = { code: 0, signal: null, error: null };

type ScriptView = Awaited<ReturnType<ArchiveBed["views"]["view"]>>;

function stepsOf(seen: (RestoreRunResponseDto | null)[]): (string | null)[] {
  return seen.map((run) =>
    run === null ? null : `${run.step}${run.failure === null ? "" : "!"}`,
  );
}

function launchCounts(seen: (RestoreRunResponseDto | null)[]): unknown[] {
  return seen.flatMap((run) =>
    run?.step === "launch" ? [run.documents.count] : [],
  );
}

describe("ArchiveService.restore", () => {
  let bed: ArchiveBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function boot(): Promise<void> {
    bed = await bootArchives({ teardownMs: TEARDOWN_MS });
    const removeWorktree = bed.git.removeWorktree.bind(bed.git);
    vi.spyOn(bed.git, "removeWorktree").mockImplementation(async (input) => {
      const removal = await removeWorktree(input);
      bed.disk.dropFolder(input.path);
      return removal;
    });
  }

  async function scriptIs(
    script: ScriptName,
    statuses: string[],
  ): Promise<ScriptView> {
    let view: ScriptView | null = null;
    await vi.waitFor(async () => {
      view = await bed.views.view(TASK, script);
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

  async function approve(script: ScriptName): Promise<void> {
    const asked = await scriptIs(script, ["waiting"]);
    await bed.service.approve({
      taskId: TASK,
      script,
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
  }

  async function archived(): Promise<void> {
    await bed.archive(1);
    await expect(bed.settled(1)).resolves.toEqual({ outcome: "done" });
  }

  function worktrees(): WorktreeService {
    return bed.module.get(WorktreeService);
  }

  function worktreePaths(): string[] {
    return bed.git.worktreesOf(ROOT).map((worktree) => worktree.path);
  }

  function launches(): number {
    return bed.processes.spawned.filter((spawned) =>
      spawned.args.includes(".verdikt/launch.sh"),
    ).length;
  }

  function published(): (RestoreRunResponseDto | null)[] {
    const seen: (RestoreRunResponseDto | null)[] = [];
    const watch = bed.module.get(RestoreWatchService);
    const publish = watch.publish.bind(watch);
    vi.spyOn(watch, "publish").mockImplementation((taskId, run) => {
      seen.push(run);
      publish(taskId, run);
    });
    return seen;
  }

  function holdRecreation(): {
    calls: ReturnType<typeof vi.spyOn>;
    release: (answer?: WorktreeRecreation) => void;
  } {
    const service = worktrees();
    const recreate = service.recreate.bind(service);
    const held = Promise.withResolvers<WorktreeRecreation | null>();
    const calls = vi
      .spyOn(service, "recreate")
      .mockImplementationOnce(async (input) => {
        const answer = await held.promise;
        return answer ?? recreate(input);
      });
    return {
      calls,
      release: (answer) => {
        held.resolve(answer ?? null);
      },
    };
  }

  async function sessionStates(): Promise<string[]> {
    const sessions = await bed.module.get(SessionService).forTasks([TASK]);
    return (sessions.get(TASK) ?? []).map((session) => session.state);
  }

  it("answers the task first, off and on top, then replays its four steps and is done at the worktree's path", async () => {
    await boot();
    await readyTask(1);
    await readyTask(2, "Add billing");
    await archived();
    const seen = published();
    const held = holdRecreation();

    const restored = await bed.restore(1);

    expect(restored.task).toMatchObject({ id: TASK, state: "off" });
    expect(restored.sessionId).toBe(restored.task.sessions[0]?.id);
    expect((await bed.listedIds())[0]).toBe(TASK);
    expect(worktreePaths()).not.toContain(WORKTREE);
    held.release();

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
      path: WORKTREE,
      shown: SHOWN,
    });
    expect(stepsOf(seen)).toEqual([
      "worktree",
      "documents",
      "launch",
      "resume",
      null,
    ]);
    expect(seen[0]).toMatchObject({
      sessionId: restored.sessionId,
      worktree: {
        path: WORKTREE,
        shown: SHOWN,
        branch: expect.stringContaining(SLUG),
      },
      documents: { count: null, folder: `.verdikt/tasks/${SLUG}` },
    });
    expect(worktreePaths()).toContain(WORKTREE);
    await expect(bed.module.get(TaskService).stateOf(TASK)).resolves.toBe("on");
    await expect(sessionStates()).resolves.toEqual(["on"]);
    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
    await expect(bed.restoreRun(1)).resolves.toMatchObject({ run: null });
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
      path: WORKTREE,
      shown: SHOWN,
    });
  });

  it("counts the documents it put back", async () => {
    await boot();
    await readyTask();
    await archived();
    const seen = published();

    await bed.restore(1);
    await bed.restoreSettled(1);

    const counts = seen.flatMap((run) =>
      run?.step === "launch" ? [run.documents.count] : [],
    );
    expect(counts[0]).toBeGreaterThan(0);
  });

  function taskFile(): string | undefined {
    return bed.disk.files.get(`${WORKTREE}/.verdikt/tasks/${SLUG}/task.md`);
  }

  async function missingWorktree(): Promise<void> {
    await boot();
    await readyTask();
    bed.disk.dropFolder(WORKTREE);
    bed.git.dropFolder(WORKTREE);
  }

  it("says which documents its server lost, even when a first try stopped after them", async () => {
    await boot();
    await readyTask();
    await archived();
    bed.disk.dropFolder(WORKTREE);
    const lost = vi
      .spyOn(bed.module.get(StorageMoveService), "bringDocumentsBack")
      .mockResolvedValueOnce({ brought: "partly", lost: ["docs/plan.md"] });
    vi.spyOn(worktrees(), "recreate").mockResolvedValueOnce({
      kind: "branch-missing",
    });

    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "failed",
      lostDocuments: [],
    });
    await bed.restore(1);

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      lostDocuments: ["docs/plan.md"],
    });
    expect(lost).toHaveBeenCalledTimes(2);
  });

  it("writes task.md back from the first prompt when no copy was kept and a solo sync answers nothing, and counts it", async () => {
    await missingWorktree();
    expect(taskFile()).toBeUndefined();
    const fetched = vi.spyOn(bed.module.get(SyncService), "putBackDocuments");
    const seen = published();

    await bed.restoreWorktree(1, "kept");
    await bed.restoreSettled(1);

    await expect(fetched.mock.results[0]?.value).resolves.toBeNull();
    expect(taskFile()).toContain("Fix the login");
    expect(launchCounts(seen)[0]).toBe(1);
  });

  it("restores the task without its task.md, and logs why, when a link takes its folder out of the worktree", async () => {
    await missingWorktree();
    bed.disk.link(`${WORKTREE}/.verdikt/tasks`, "/code/other");
    const seen = published();

    await bed.restoreWorktree(1, "kept");

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      path: WORKTREE,
    });
    expect(launchCounts(seen)[0]).toBeNull();
    expect(bed.disk.files.has(`/code/other/${SLUG}/task.md`)).toBe(false);
    expect(bed.logger.messages("warn")).toContain(
      "the task file of a restored task was not written back",
    );
  });

  it("restores the documents and task.md through a link that stays in the worktree", async () => {
    await missingWorktree();
    bed.disk.link(`${WORKTREE}/.verdikt/tasks`, `${WORKTREE}/docs/tasks`);

    await bed.restoreWorktree(1, "kept");

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });
    expect(
      bed.disk.files.get(`${WORKTREE}/docs/tasks/${SLUG}/task.md`),
    ).toContain("Fix the login");
  });

  it("counts the task.md it writes with the documents a copy without it put back", async () => {
    await missingWorktree();
    vi.spyOn(worktrees(), "putBackDocuments").mockResolvedValueOnce({
      putBack: ["plan.md"],
      alreadyThere: ["notes.md"],
      failed: [],
    });
    const seen = published();

    await bed.restoreWorktree(1, "kept");
    await bed.restoreSettled(1);

    expect(taskFile()).toContain("Fix the login");
    expect(launchCounts(seen)[0]).toBe(3);
  });

  it("counts no document when there is no copy and no session", async () => {
    await missingWorktree();
    vi.spyOn(bed.module.get(SessionService), "firstPromptOf").mockResolvedValue(
      null,
    );
    const seen = published();

    await bed.restoreWorktree(1, "kept");
    await bed.restoreSettled(1);

    expect(taskFile()).toBeUndefined();
    expect(launchCounts(seen)[0]).toBeNull();
  });

  it("keeps the task.md the copy put back, and counts each document once", async () => {
    await boot();
    await readyTask();
    await archived();
    const kept = await worktrees().keptDocuments(TASK);
    const restoreTaskFile = vi.spyOn(worktrees(), "restoreTaskFile");
    const seen = published();

    await bed.restore(1);
    await bed.restoreSettled(1);

    await expect(restoreTaskFile.mock.results[0]?.value).resolves.toBe(false);
    expect(taskFile()).toContain("Fix the login");
    expect(launchCounts(seen)[0]).toBe(kept?.length);
  });

  it("puts back the server's copy of a document rewritten since the last archive, not the older kept copy", async () => {
    await boot();
    await readyTask();
    await archived();
    await bed.restore(1);
    await bed.restoreSettled(1);
    bed.disk.dropFolder(WORKTREE);
    bed.git.dropFolder(WORKTREE);
    const rewritten = `.verdikt/tasks/${SLUG}/task.md`;
    vi.spyOn(
      bed.module.get(SyncService),
      "putBackDocuments",
    ).mockImplementationOnce((taskId) => {
      const path = `${WORKTREE}/${rewritten}`;
      if (!bed.disk.files.has(path)) {
        bed.disk.writeFile({ path, content: "# The plan, rewritten" });
      }
      return Promise.resolve(taskId === TASK ? [rewritten, "rates.md"] : []);
    });
    const seen = published();

    await bed.restoreWorktree(1, "kept");
    await bed.restoreSettled(1);

    expect(taskFile()).toBe("# The plan, rewritten");
    const copy = await worktrees().keptDocuments(TASK);
    expect(launchCounts(seen)[0]).toBe((copy?.length ?? 0) + 1);
  });

  it("counts each path once across the kept copy, the server and task.md", async () => {
    await missingWorktree();
    vi.spyOn(worktrees(), "putBackDocuments").mockResolvedValueOnce({
      putBack: ["plan.md"],
      alreadyThere: ["notes.md"],
      failed: [],
    });
    vi.spyOn(
      bed.module.get(SyncService),
      "putBackDocuments",
    ).mockResolvedValueOnce(["plan.md", "notes.md", "rates.md"]);
    const seen = published();

    await bed.restoreWorktree(1, "kept");
    await bed.restoreSettled(1);

    expect(taskFile()).toContain("Fix the login");
    expect(launchCounts(seen)[0]).toBe(4);
  });

  it("counts what the server alone put back, without a copy or a session", async () => {
    await missingWorktree();
    vi.spyOn(bed.module.get(SessionService), "firstPromptOf").mockResolvedValue(
      null,
    );
    vi.spyOn(
      bed.module.get(SyncService),
      "putBackDocuments",
    ).mockResolvedValueOnce(["rates.md"]);
    const seen = published();

    await bed.restoreWorktree(1, "kept");
    await bed.restoreSettled(1);

    expect(taskFile()).toBeUndefined();
    expect(launchCounts(seen)[0]).toBe(1);
  });

  it("runs one sequence for two restores at once, and answers both the same", async () => {
    await boot();
    await readyTask();
    await archived();
    const recreate = vi.spyOn(worktrees(), "recreate");

    const [first, second] = await Promise.all([bed.restore(1), bed.restore(1)]);
    await bed.restoreSettled(1);

    expect(second.sessionId).toBe(first.sessionId);
    expect(second.task.id).toBe(TASK);
    expect(recreate).toHaveBeenCalledTimes(1);
  });

  it.each<{
    recreation: WorktreeRecreation;
    cause: string;
    detail: string | null;
  }>([
    {
      recreation: { kind: "path-occupied" },
      cause: "path-occupied",
      detail: null,
    },
    {
      recreation: { kind: "already-registered", branch: "main" },
      cause: "path-occupied",
      detail: null,
    },
    {
      recreation: { kind: "already-registered", branch: null },
      cause: "path-occupied",
      detail: null,
    },
    {
      recreation: { kind: "branch-elsewhere", path: "/code/platform-other" },
      cause: "branch-elsewhere",
      detail: "/code/platform-other",
    },
    {
      recreation: {
        kind: "branch-elsewhere",
        path: "/fake/home/code/platform-other",
      },
      cause: "branch-elsewhere",
      detail: "~/code/platform-other",
    },
    {
      recreation: { kind: "locked-by-other" },
      cause: "locked-by-other",
      detail: null,
    },
    {
      recreation: { kind: "branch-missing" },
      cause: "branch-missing",
      detail: null,
    },
    {
      recreation: { kind: "branch-ambiguous" },
      cause: "branch-unavailable",
      detail: null,
    },
    {
      recreation: { kind: "branch-unavailable" },
      cause: "branch-unavailable",
      detail: null,
    },
    {
      recreation: { kind: "repo-missing" },
      cause: "repo-missing",
      detail: null,
    },
    { recreation: { kind: "git-missing" }, cause: "git-missing", detail: null },
    { recreation: { kind: "git-too-old" }, cause: "git-too-old", detail: null },
    { recreation: { kind: "timed-out" }, cause: "timed-out", detail: null },
    {
      recreation: { kind: "base-missing" },
      cause: "base-missing",
      detail: null,
    },
    { recreation: { kind: "no-worktree" }, cause: "unknown", detail: null },
    { recreation: { kind: "unknown" }, cause: "unknown", detail: null },
  ])(
    "fails at the worktree on $recreation.kind as $cause, keeps the task restored and its documents kept",
    async ({ recreation, cause, detail }) => {
      await boot();
      await readyTask();
      await archived();
      const kept = await worktrees().keptDocuments(TASK);
      expect(kept?.length).toBeGreaterThan(0);
      vi.spyOn(worktrees(), "recreate").mockResolvedValueOnce(recreation);

      await bed.restore(1);

      await expect(bed.restoreSettled(1)).resolves.toEqual({
        outcome: "failed",
        conflict: null,
        lostDocuments: [],
        step: "worktree",
      });
      await expect(bed.restoreRun(1)).resolves.toMatchObject({
        run: { step: "worktree", failure: { cause, detail } },
      });
      await expect(worktrees().keptDocuments(TASK)).resolves.toEqual(kept);
      expect(await bed.listedIds()).toContain(TASK);
      await expect(bed.module.get(TaskService).stateOf(TASK)).resolves.toBe(
        "off",
      );
    },
  );

  it("is done with a worktree already registered on its own branch", async () => {
    await boot();
    await readyTask();
    const branch = (await worktrees().forTasks([TASK])).get(TASK)?.branch;
    await archived();
    vi.spyOn(worktrees(), "recreate").mockResolvedValueOnce({
      kind: "already-registered",
      branch: branch ?? null,
    });

    await bed.restore(1);

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
    });
  });

  it("fails as repo-missing when the repo is gone, and as unknown when a step throws", async () => {
    await boot();
    await readyTask();
    await archived();
    vi.spyOn(worktrees(), "placeOf").mockResolvedValueOnce(null);

    await bed.restore(1);
    await bed.restoreSettled(1);
    await expect(bed.restoreRun(1)).resolves.toMatchObject({
      run: { failure: { cause: "repo-missing" } },
    });

    vi.spyOn(worktrees(), "putBackDocuments").mockRejectedValueOnce(
      new Error("disk unplugged"),
    );
    await bed.restore(1);

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      conflict: null,
      lostDocuments: [],
      step: "documents",
    });
    await expect(bed.restoreRun(1)).resolves.toMatchObject({
      run: { step: "documents", failure: { cause: "unknown", detail: null } },
    });
  });

  it.each(["worktree", "documents"])(
    "says the flow could not come back when its %s step does not bring it back",
    async (step) => {
      await boot();
      await readyTask();
      await archived();
      vi.spyOn(worktrees(), "bringLanesBack").mockResolvedValueOnce(
        step !== "worktree",
      );
      vi.spyOn(bed.module.get(FlowService), "bringRunsBack").mockResolvedValue(
        false,
      );

      await bed.restore(1);

      await expect(bed.restoreSettled(1)).resolves.toMatchObject({
        outcome: "failed",
      });
      await expect(bed.restoreRun(1)).resolves.toMatchObject({
        run: { step, failure: { cause: "flow-not-back", detail: null } },
      });
    },
  );

  it("replays every step from the worktree when it is tried again", async () => {
    await boot();
    await readyTask();
    await archived();
    vi.spyOn(worktrees(), "recreate").mockResolvedValueOnce({
      kind: "locked-by-other",
    });
    await bed.restore(1);
    await bed.restoreSettled(1);
    const seen = published();

    await bed.restore(1);

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
    });
    expect(stepsOf(seen)).toEqual([
      "worktree",
      "documents",
      "launch",
      "resume",
      null,
    ]);
    expect(worktreePaths()).toContain(WORKTREE);
  });

  it("waits for the archive's cleaning before it recreates the worktree", async () => {
    await boot();
    bed.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await readyTask();
    await scriptIs("launch", ["absent"]);
    await bed.turnTask({ index: 1, state: "off" });
    await approve("teardown");
    bed.processes.exit(FIRST_PID, EXITED);
    await scriptIs("teardown", ["passed"]);
    await bed.turnTask({ index: 1, state: "on" });
    const order: string[] = [];
    const service = worktrees();
    const remove = service.remove.bind(service);
    const recreate = service.recreate.bind(service);
    vi.spyOn(service, "remove").mockImplementation(async (input) => {
      order.push("remove");
      return remove(input);
    });
    vi.spyOn(service, "recreate").mockImplementation(async (input) => {
      order.push("recreate");
      return recreate(input);
    });

    await bed.archive(1);
    await bed.restore(1);
    bed.processes.exit(FIRST_PID + 1, EXITED);

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
    });
    expect(order).toEqual(["remove", "recreate"]);
    expect(worktreePaths()).toContain(WORKTREE);
  });

  it("deletes the archive run a failed cleaning left", async () => {
    await boot();
    await readyTask();
    await archived();
    await bed.runs.save(
      ArchiveRunAggregate.start({
        taskId: TASK,
        repoRoot: ROOT,
        at: bed.clock.now(),
      }),
    );

    await bed.restore(1);
    await bed.restoreSettled(1);

    await expect(bed.runs.findAll()).resolves.toEqual([]);
  });

  it("stops a restore under way when the task is archived again, and deletes its run", async () => {
    await boot();
    await readyTask();
    await archived();
    const held = holdRecreation();
    await bed.restore(1);
    await vi.waitFor(() => {
      expect(held.calls).toHaveBeenCalled();
    });
    const seen = published();

    const archiving = bed.archive(1);
    held.release({ kind: "recreated", from: "local" });
    await archiving;

    await expect(bed.module.get(TaskService).isArchived(TASK)).resolves.toBe(
      true,
    );
    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
    expect(seen.at(-1)).toBeNull();
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "none",
      conflict: null,
      lostDocuments: [],
    });
  });

  it("answers a task that is not archived as it is and replays no step", async () => {
    await boot();
    await readyTask();
    const recreate = vi.spyOn(worktrees(), "recreate");

    const restored = await bed.restore(1);

    expect(restored.task).toMatchObject({ id: TASK, state: "on" });
    expect(restored.sessionId).toBe(restored.task.sessions[0]?.id);
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "none",
      conflict: null,
      lostDocuments: [],
    });
    await expect(bed.restoreRun(1)).resolves.toEqual({ run: null, next: 0 });
    expect(recreate).not.toHaveBeenCalled();
  });

  it("waits at launch while launch asks, and is done once it is approved and passes", async () => {
    await boot();
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    await readyTask();
    await scriptIs("launch", ["waiting"]);
    await archived();

    await bed.restore(1);
    await vi.waitFor(async () => {
      await expect(bed.restoreRun(1)).resolves.toMatchObject({
        run: { step: "launch", failure: null },
      });
    });
    await approve("launch");
    bed.processes.exit(FIRST_PID, EXITED);

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
    });
    expect(launches()).toBe(1);
  });

  it("stops without a failure when the task is turned off while launch asks", async () => {
    await boot();
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    await readyTask();
    await scriptIs("launch", ["waiting"]);
    await archived();

    await bed.restore(1);
    await vi.waitFor(async () => {
      await expect(bed.restoreRun(1)).resolves.toMatchObject({
        run: { step: "launch" },
      });
    });
    await bed.turnTask({ index: 1, state: "off" });

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "none",
      conflict: null,
      lostDocuments: [],
    });
    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
    await expect(bed.restoreRun(1)).resolves.toMatchObject({ run: null });
  });

  it("stops a restore waiting at launch when the task is archived again", async () => {
    await boot();
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    await readyTask();
    await scriptIs("launch", ["waiting"]);
    await archived();
    await bed.restore(1);
    await vi.waitFor(async () => {
      await expect(bed.restoreRun(1)).resolves.toMatchObject({
        run: { step: "launch", failure: null },
      });
    });

    await bed.archive(1);

    await expect(bed.module.get(TaskService).isArchived(TASK)).resolves.toBe(
      true,
    );
    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "none",
      conflict: null,
      lostDocuments: [],
    });
  });

  it("runs launch itself when the task was turned on before the launch step", async () => {
    await boot();
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    await readyTask();
    await approve("launch");
    bed.processes.exit(FIRST_PID, EXITED);
    await scriptIs("launch", ["passed"]);
    await archived();
    const held = holdRecreation();
    await bed.restore(1);
    await vi.waitFor(() => {
      expect(held.calls).toHaveBeenCalled();
    });

    await bed.turnTask({ index: 1, state: "on" });
    held.release();
    await vi.waitFor(() => {
      expect(launches()).toBe(2);
    });
    bed.processes.exit(FIRST_PID + 1, EXITED);

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
    });
    expect(launches()).toBe(2);
  });

  it("resumes no session for a task without one, and is not failed by a session that cannot turn on", async () => {
    await boot();
    await readyTask();
    await archived();
    vi.spyOn(bed.module.get(SessionService), "turn").mockRejectedValueOnce(
      new Error("the session is gone"),
    );

    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
    });

    await bed.archive(1);
    await bed.settled(1);
    vi.spyOn(bed.module.get(SessionService), "forTasks").mockResolvedValue(
      new Map(),
    );
    const turn = vi.spyOn(bed.module.get(SessionService), "turn");
    turn.mockClear();
    const restored = await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
    });

    expect(restored.sessionId).toBeNull();
    expect(turn).not.toHaveBeenCalled();
  });

  it("brings the conversation back before it looks whether the session can go on, and restores the task even when it cannot", async () => {
    await boot();
    await readyTask();
    await archived();
    const sessions = bed.module.get(SessionService);
    const steps: string[] = [];
    vi.spyOn(sessions, "bringConversationBack").mockImplementation(() => {
      steps.push("brought back");
      return Promise.resolve();
    });
    vi.spyOn(bed.module.get(FlowService), "reopensSession").mockImplementation(
      () => {
        steps.push("reopens");
        return Promise.resolve(true);
      },
    );
    await bed.restore(1);
    await bed.restoreSettled(1);
    expect(steps).toEqual(["brought back", "reopens"]);

    await bed.archive(1);
    await bed.settled(1);
    vi.spyOn(sessions, "bringConversationBack").mockRejectedValue(
      new Error("the server is away"),
    );
    const turn = vi.spyOn(sessions, "turn");
    turn.mockClear();
    await bed.restore(1);

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });
    expect(turn).not.toHaveBeenCalled();
  });

  it("does not hold an archive back while a conversation is on its way, and leaves its session off", async () => {
    await boot();
    await readyTask();
    await archived();
    const sessions = bed.module.get(SessionService);
    const asked = Promise.withResolvers<undefined>();
    const onItsWay = Promise.withResolvers<undefined>();
    vi.spyOn(sessions, "bringConversationBack").mockImplementation(() => {
      asked.resolve(undefined);
      return onItsWay.promise;
    });
    const turn = vi.spyOn(sessions, "turn");
    await bed.restore(1);
    await asked.promise;

    await archived();

    expect(turn).not.toHaveBeenCalled();
    onItsWay.resolve(undefined);
  });

  it("answers the run it has from the stream, then from the table after it forgot it", async () => {
    await boot();
    await readyTask();
    await archived();
    vi.spyOn(worktrees(), "recreate").mockResolvedValueOnce({
      kind: "timed-out",
    });
    await bed.restore(1);
    await bed.restoreSettled(1);

    const snapshot = await bed.restoreRun(1);
    const watched = bed.archives.watchRestore({ taskId: TASK, after: 0 });

    await expect(watched.next()).resolves.toEqual({
      done: false,
      value: snapshot,
    });
    await watched.return(undefined);
  });
});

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

describe("ArchiveService.restore on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: RealArchiveBed;
  let top: string;

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  it("answers the task on top first, then recreates the worktree at its path on the kept branch, puts back and counts the documents, runs launch again and turns the session on once", async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-restore-")));
    const root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "config", "user.name", "Ada Lovelace");
    await writeFile(join(root, "README.md"), "# Platform\n");
    git(root, "add", "README.md");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootRealArchives({
      processes: processes.service,
      path: SETUP_ENV.PATH,
      keptDocuments: join(top, "archived-documents"),
    });
    const fakes = fakeScriptsOf(bed.module);
    const scripts = bed.module.get(ScriptService);
    const repoId = await bed.seedRepo(root);
    await bed.createTask({ repoId, index: 1, title: "Fix the login" });
    let path = "";
    await vi.waitFor(async () => {
      const place = await bed.module.get(WorktreeService).placeOf(TASK);
      expect(place).not.toBeNull();
      path = place?.path ?? "";
    });
    await bed.createTask({ repoId, index: 2, title: "Add billing" });
    const taskFolder = join(path, ".verdikt", "tasks", SLUG);
    await mkdir(taskFolder, { recursive: true });
    await writeFile(join(taskFolder, "plan.md"), "# Plan\n");
    fakes.scripts.write(join(path, ".verdikt", "launch.sh"), LAUNCH);
    const asked = await scripts.run(TASK, "launch");
    await scripts.approve({
      taskId: TASK,
      script: "launch",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
    const passed = scripts.launchEnded(TASK, {
      signal: new AbortController().signal,
      start: () => Promise.resolve(),
    });
    fakes.processes.exit(FIRST_PID, EXITED);
    await expect(passed).resolves.toBe("passed");
    await bed.archive(1);
    await expect(bed.settled(1)).resolves.toEqual({ outcome: "done" });
    const turn = vi.spyOn(bed.module.get(SessionService), "turn");
    const service = bed.module.get(WorktreeService);
    const recreate = service.recreate.bind(service);
    const held = Promise.withResolvers<void>();
    const recreating = vi
      .spyOn(service, "recreate")
      .mockImplementationOnce(async (input) => {
        await held.promise;
        return recreate(input);
      });
    const seen: (RestoreRunResponseDto | null)[] = [];
    const watch = bed.module.get(RestoreWatchService);
    const publish = watch.publish.bind(watch);
    vi.spyOn(watch, "publish").mockImplementation((taskId, run) => {
      seen.push(run);
      publish(taskId, run);
    });

    const restored = await bed.restore(1);
    expect(restored.task.state).toBe("off");
    expect((await bed.listedIds())[0]).toBe(TASK);
    expect(git(root, "worktree", "list", "--porcelain")).not.toContain(
      `worktree ${path}\n`,
    );
    held.resolve();
    await vi.waitFor(() => {
      expect(fakes.processes.spawned).toHaveLength(2);
    });
    fakes.processes.exit(FIRST_PID + 1, EXITED);

    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
      path,
      shown: path,
    });
    expect(recreating).toHaveBeenCalledTimes(1);
    const listed = git(root, "worktree", "list", "--porcelain");
    expect(listed).toContain(`worktree ${path}`);
    expect(listed).toContain("branch refs/heads/ada/fix-the-login");
    await expect(readFile(join(taskFolder, "plan.md"), "utf8")).resolves.toBe(
      "# Plan\n",
    );
    expect((await readdir(taskFolder)).toSorted()).toEqual([
      "plan.md",
      "task.md",
    ]);
    expect(
      seen.flatMap((run) =>
        run?.step === "launch" ? [run.documents.count] : [],
      )[0],
    ).toBe(2);
    expect(turn).toHaveBeenCalledTimes(1);
    expect(turn).toHaveBeenCalledWith(restored.sessionId, "on");
  });
});

describe("ArchiveService.restoreWorktree on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: RealArchiveBed;
  let top: string;
  let root: string;
  let path: string;
  let branch: string;

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  async function deletedWorktree(): Promise<void> {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-restore-")));
    root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "config", "user.name", "Ada Lovelace");
    await writeFile(join(root, "README.md"), "# Platform\n");
    git(root, "add", "README.md");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootRealArchives({
      processes: processes.service,
      path: SETUP_ENV.PATH,
      keptDocuments: join(top, "archived-documents"),
    });
    const repoId = await bed.seedRepo(root);
    await bed.createTask({ repoId, index: 1, title: "Fix the login" });
    await vi.waitFor(async () => {
      const place = await bed.module.get(WorktreeService).placeOf(TASK);
      expect(place).not.toBeNull();
      path = place?.path ?? "";
    });
    const views = await bed.module.get(WorktreeService).forTasks([TASK]);
    branch = views.get(TASK)?.branch ?? "";
    await rm(path, { recursive: true, force: true });
  }

  function blockOf(): string[] {
    return (
      git(root, "worktree", "list", "--porcelain")
        .split("\n\n")
        .find((block) => block.startsWith(`worktree ${path}\n`))
        ?.split("\n") ?? []
    );
  }

  it("brings a deleted worktree back at its path, locked, on the kept branch, with its task.md", async () => {
    await deletedWorktree();
    await expect(bed.worktreePresence(1)).resolves.toMatchObject({
      kind: "missing",
      branch: { name: branch, state: "kept", base: "main" },
    });

    await bed.restoreWorktree(1, "kept");

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
      path,
    });
    expect(blockOf()).toContain(`branch refs/heads/${branch}`);
    expect(blockOf().some((line) => line.startsWith("locked"))).toBe(true);
    await expect(
      readFile(
        join(path, ".verdikt", "tasks", basename(path), "task.md"),
        "utf8",
      ),
    ).resolves.toContain("Fix the login");
    await expect(bed.worktreePresence(1)).resolves.toEqual({ kind: "present" });
  });

  it("starts the branch again from the base when its ref was deleted too", async () => {
    await deletedWorktree();
    git(root, "update-ref", "-d", `refs/heads/${branch}`);
    await expect(bed.worktreePresence(1)).resolves.toMatchObject({
      branch: { state: "gone", base: "main" },
    });

    await bed.restoreWorktree(1, "new-from-base");

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
      path,
    });
    expect(blockOf()).toContain(`branch refs/heads/${branch}`);
    expect(git(root, "rev-parse", branch)).toBe(git(root, "rev-parse", "main"));
  });
});

function shaOf(cwd: string, revision: string): string {
  return git(cwd, "rev-parse", "--verify", revision).trim();
}

function headOf(cwd: string): string {
  return git(cwd, "branch", "--show-current").trim();
}

function commitIn(cwd: string, message: string): string {
  git(cwd, "commit", "--quiet", "--allow-empty", "-m", message);
  return shaOf(cwd, "HEAD");
}

const UNCOMMITTED_REF = `refs/verdikt/archived/${TASK}`;

function refOf(commit: string): string {
  return `refs/verdikt/detached/${TASK}/${commit}`;
}

describe("ArchiveService keeps every commit on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: RealArchiveBed;
  let top: string;
  let root: string;
  let path: string;
  let branch: string;

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  async function readyTask(startRef?: string): Promise<void> {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-commits-")));
    root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "config", "user.name", "Ada Lovelace");
    await writeFile(join(root, "README.md"), "# Platform\n");
    git(root, "add", "README.md");
    git(root, "commit", "--quiet", "-m", "first");
    if (startRef !== undefined) {
      git(root, "switch", "--quiet", "--create", "next");
      commitIn(root, "only on next");
      git(root, "switch", "--quiet", "main");
    }
    processes = await bootRealProcessService();
    bed = await bootRealArchives({
      processes: processes.service,
      path: SETUP_ENV.PATH,
      keptDocuments: join(top, "archived-documents"),
    });
    const repoId = await bed.seedRepo(root);
    await bed.createTask({
      repoId,
      index: 1,
      title: "Fix the login",
      ...(startRef === undefined ? {} : { startRef }),
    });
    await vi.waitFor(async () => {
      const place = await bed.module.get(WorktreeService).placeOf(TASK);
      expect(place).not.toBeNull();
      path = place?.path ?? "";
    });
    branch = headOf(path);
  }

  function verdiktRefs(): string[] {
    return git(root, "for-each-ref", "--format=%(refname)", "refs/verdikt")
      .split("\n")
      .filter((ref) => ref !== "");
  }

  function collectGarbage(): void {
    git(root, "reflog", "expire", "--expire=now", "--all");
    git(root, "gc", "--quiet", "--prune=now");
  }

  async function archived(): Promise<void> {
    await bed.archive(1);
    await expect(bed.settled(1)).resolves.toEqual({ outcome: "done" });
    expect(git(root, "worktree", "list", "--porcelain")).not.toContain(path);
  }

  async function restored(): Promise<void> {
    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      path,
    });
  }

  async function refusedAs(cause: string): Promise<void> {
    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toEqual({
      outcome: "failed",
      step: "worktree",
      conflict: null,
      lostDocuments: [],
    });
    await expect(bed.restoreRun(1)).resolves.toMatchObject({
      run: { failure: { cause } },
    });
  }

  it("keeps a commit made on a detached HEAD, brings the task back on it, and does so again the next time", async () => {
    await readyTask();
    const before = shaOf(root, branch);
    git(path, "switch", "--quiet", "--detach");
    const first = commitIn(path, "on a detached HEAD");

    await archived();
    expect(verdiktRefs()).toEqual([refOf(first)]);
    collectGarbage();
    await restored();

    expect(shaOf(path, "HEAD")).toBe(first);
    expect(headOf(path)).toBe("");
    expect(git(root, "worktree", "list", "--porcelain")).toContain(
      `locked verdikt:${TASK}`,
    );
    expect(verdiktRefs()).toEqual([]);
    collectGarbage();
    expect(shaOf(path, "HEAD")).toBe(first);

    const second = commitIn(path, "once more");
    await archived();
    expect(verdiktRefs()).toEqual([refOf(second)]);
    collectGarbage();
    await restored();
    expect(shaOf(path, "HEAD")).toBe(second);
    expect(verdiktRefs()).toEqual([]);

    git(path, "switch", "--quiet", branch);
    await archived();
    expect(verdiktRefs()).toEqual([]);
    await restored();
    expect(headOf(path)).toBe(branch);
    expect(shaOf(root, branch)).toBe(before);
  });

  it("keeps the commit and the uncommitted files side by side, and leaves no ref once both are back", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "--detach");
    const commit = commitIn(path, "on a detached HEAD");
    await writeFile(join(path, "README.md"), "# Changed\n");
    await writeFile(join(path, "notes.txt"), "uncommitted\n");

    await archived();
    expect(verdiktRefs()).toEqual([UNCOMMITTED_REF, refOf(commit)]);
    collectGarbage();
    await restored();

    expect(shaOf(path, "HEAD")).toBe(commit);
    expect(headOf(path)).toBe("");
    expect(git(path, "status", "--porcelain")).toBe(
      " M README.md\n?? notes.txt\n",
    );
    expect(verdiktRefs()).toEqual([]);
  });

  it("keeps both through a restore that could not put the files back, archived again", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "--detach");
    const commit = commitIn(path, "on a detached HEAD");
    await writeFile(join(path, "notes.txt"), "uncommitted\n");
    await archived();
    vi.spyOn(bed.module.get(GitService), "writeTree").mockResolvedValueOnce(
      false,
    );

    await refusedAs("uncommitted-not-put-back");
    expect(shaOf(path, "HEAD")).toBe(commit);
    expect(verdiktRefs()).toEqual([UNCOMMITTED_REF]);
    await archived();
    expect(verdiktRefs()).toEqual([UNCOMMITTED_REF, refOf(commit)]);
    collectGarbage();
    await restored();

    expect(shaOf(path, "HEAD")).toBe(commit);
    expect(await readFile(join(path, "notes.txt"), "utf8")).toBe(
      "uncommitted\n",
    );
    expect(verdiktRefs()).toEqual([]);
  });

  it("puts the uncommitted files back on the branch the worktree was switched to", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "-c", "other");
    await writeFile(join(path, "README.md"), "# Other\n");
    git(path, "commit", "--quiet", "--all", "-m", "on another branch");
    await writeFile(join(path, "README.md"), "# Other\nuncommitted\n");

    await archived();
    await bed.restore(1);

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
    });
    expect(headOf(path)).toBe("other");
    expect(git(path, "status", "--porcelain")).toBe(" M README.md\n");
    expect(verdiktRefs()).toEqual([]);
  });

  it("puts a file git ignores in no commit and no kept copy", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "--detach");
    await writeFile(join(path, ".gitignore"), ".env\n");
    git(path, "add", ".gitignore");
    commitIn(path, "ignore .env");
    await writeFile(join(path, ".env"), "TOKEN=secret\n");
    await writeFile(join(path, "notes.txt"), "uncommitted\n");
    const blob = git(path, "hash-object", ".env").trim();

    await archived();

    expect(git(root, "rev-list", "--objects", "--all")).toContain("notes.txt");
    expect(
      git(
        root,
        "cat-file",
        "--batch-all-objects",
        "--batch-check=%(objectname)",
      ),
    ).not.toContain(blob);
    const kept = await readdir(join(top, "archived-documents"), {
      recursive: true,
    });
    expect(kept.some((name) => basename(name) === ".env")).toBe(false);
  });

  it("brings the task back on the branch the worktree was switched to, with its commits", async () => {
    await readyTask();
    const before = shaOf(root, branch);
    git(path, "switch", "--quiet", "-c", "other");
    const commit = commitIn(path, "on another branch");

    await archived();
    expect(verdiktRefs()).toEqual([]);
    await restored();

    expect(headOf(path)).toBe("other");
    expect(shaOf(path, "HEAD")).toBe(commit);
    expect(shaOf(root, branch)).toBe(before);
  });

  it("comes back on the switched branch where it now is, and moves no branch", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "-c", "other");
    commitIn(path, "on another branch");
    await archived();
    git(root, "switch", "--quiet", "other");
    const moved = commitIn(root, "by hand since");

    await refusedAs("branch-elsewhere");
    git(root, "switch", "--quiet", "main");
    await restored();

    expect(headOf(path)).toBe("other");
    expect(shaOf(path, "HEAD")).toBe(moved);
  });

  it("does not make a deleted switched branch again without being asked", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "-c", "other");
    commitIn(path, "on another branch");
    await archived();
    git(root, "branch", "--quiet", "-D", "other");

    await refusedAs("branch-missing");

    expect(git(root, "branch", "--list", "other")).toBe("");
  });

  it("removes nothing, and fails the archive, when the detached ref cannot be written", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "--detach");
    const commit = commitIn(path, "on a detached HEAD");
    const locked = join(root, ".git", `${refOf(commit)}.lock`);
    await mkdir(dirname(locked), { recursive: true });
    await writeFile(locked, "");

    await bed.archive(1);

    await expect(bed.settled(1)).resolves.toEqual({ outcome: "failed" });
    await expect(bed.runs.getById(TASK)).resolves.toMatchObject({
      step: "removal",
      failure: "unknown",
    });
    expect(shaOf(path, "HEAD")).toBe(commit);
    expect(git(root, "worktree", "list", "--porcelain")).toContain(
      `locked verdikt:${TASK}`,
    );
    await rm(locked);
    await restored();
    expect(shaOf(path, "HEAD")).toBe(commit);
  });

  it("restores a task whose removal failed after its worktree was switched to another branch", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "-c", "other");
    const commit = commitIn(path, "on another branch");
    vi.spyOn(bed.module.get(WorktreeService), "remove").mockResolvedValueOnce({
      git: "registered",
      disk: "present",
      stopped: "timed-out",
    });
    await bed.archive(1);
    await expect(bed.settled(1)).resolves.toEqual({ outcome: "failed" });

    await restored();

    expect(headOf(path)).toBe("other");
    expect(shaOf(path, "HEAD")).toBe(commit);
  });

  it("neither lists nor pushes the detached ref with the branches", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "--detach");
    const commit = commitIn(path, "on a detached HEAD");
    await archived();
    const remote = join(top, "remote.git");
    git(top, "init", "--quiet", "--bare", remote);
    git(root, "remote", "add", "origin", remote);

    git(root, "push", "--quiet", "--all", "origin");

    expect(verdiktRefs()).toEqual([refOf(commit)]);
    expect(git(remote, "for-each-ref", "refs/verdikt")).toBe("");
    await expect(bed.module.get(GitService).branches(root)).resolves.toEqual(
      [branch, "main"].toSorted(),
    );
  });

  it("keeps the detached commit of a worktree whose folder was deleted, through an archive and through a missing worktree", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "--detach");
    const commit = commitIn(path, "on a detached HEAD");
    await rm(path, { recursive: true, force: true });

    await bed.restoreWorktree(1, "kept");
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });
    expect(shaOf(path, "HEAD")).toBe(commit);
    expect(verdiktRefs()).toEqual([]);

    await rm(path, { recursive: true, force: true });
    await archived();
    collectGarbage();
    await restored();
    expect(shaOf(path, "HEAD")).toBe(commit);
  });

  it("keeps the detached commit of a missing worktree started again from the base", async () => {
    await readyTask();
    git(path, "switch", "--quiet", "--detach");
    const commit = commitIn(path, "on a detached HEAD");
    git(root, "branch", "--quiet", "-D", branch);
    await rm(path, { recursive: true, force: true });

    await bed.restoreWorktree(1, "new-from-base");
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });

    expect(headOf(path)).toBe(branch);
    expect(verdiktRefs()).toEqual([refOf(commit)]);
    await archived();
    await restored();
    expect(headOf(path)).toBe(branch);
    expect(verdiktRefs()).toEqual([refOf(commit)]);
  });

  it("keeps the commits of a task that started from another branch, on its branch and on a detached HEAD, though that branch is gone", async () => {
    await readyTask("refs/heads/next");
    expect(shaOf(path, "HEAD")).toBe(shaOf(root, "next"));
    const onBranch = commitIn(path, "on the branch of the task");
    git(root, "branch", "--quiet", "-D", "next");

    await archived();
    collectGarbage();
    await restored();
    expect(headOf(path)).toBe(branch);
    expect(shaOf(path, "HEAD")).toBe(onBranch);

    git(path, "switch", "--quiet", "--detach");
    const detached = commitIn(path, "on a detached HEAD");
    await archived();
    expect(verdiktRefs()).toEqual([refOf(detached)]);
    collectGarbage();
    await restored();
    expect(headOf(path)).toBe("");
    expect(shaOf(path, "HEAD")).toBe(detached);
    expect(verdiktRefs()).toEqual([]);
  });

  it("starts a missing worktree again from the branch its task started from, and keeps the detached commit it was on", async () => {
    await readyTask("refs/heads/next");
    git(path, "switch", "--quiet", "--detach");
    const commit = commitIn(path, "on a detached HEAD");
    git(root, "branch", "--quiet", "-D", branch);
    await rm(path, { recursive: true, force: true });

    await bed.restoreWorktree(1, "new-from-base");
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });

    expect(headOf(path)).toBe(branch);
    expect(shaOf(path, "HEAD")).toBe(shaOf(root, "next"));
    expect(verdiktRefs()).toEqual([refOf(commit)]);
  });
});
