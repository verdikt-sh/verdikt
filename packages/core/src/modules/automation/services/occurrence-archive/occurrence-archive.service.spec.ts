import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";
import { OccurrenceArchiveService } from "@repo/core/modules/automation/services/occurrence-archive/occurrence-archive.service";
import { WINDOW_BACK_MS } from "@repo/core/modules/automation/services/shown-task/shown-task.service";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  endFetch,
  REPORT,
  runAutomation,
  trustScripts,
} from "@repo/core/test-utils/automation-testing";
import { answerStepOf } from "@repo/core/test-utils/flow-run-testing";
import { FLOW_BED_ROOT } from "@repo/core/test-utils/flow-testing";
import { fakeScriptsOf } from "@repo/core/test-utils/script-testing";
import { reopenTasks } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FETCH_ONLY = `
inputs:
  client: { type: text, required: true, label: Client }
steps:
  - id: fetch
    run: ./scripts/fetch.sh
`;
const TEARDOWN = "#!/bin/sh\ndocker compose down\n";

interface StartedRun {
  id: string;
  taskId: string;
}

describe("OccurrenceArchiveService", () => {
  let bed: AutomationBed;
  let tasks: TaskService;
  let automationId: string;

  beforeEach(async () => {
    bed = await bootAutomations();
    tasks = bed.module.get(TaskService);
    bed.putFlow("report", FETCH_ONLY);
    await trustScripts(bed);
    ({ id: automationId } = await createAutomation(bed));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function worktreePaths(): string[] {
    return bed.git
      .worktreesOf(FLOW_BED_ROOT)
      .map(({ path }) => path)
      .filter((path) => path !== FLOW_BED_ROOT);
  }

  async function shownPage({
    taskId,
  }: StartedRun): Promise<() => Promise<void>> {
    const stop = new AbortController();
    const page = bed.automations.watchShownTask(
      { taskId },
      { signal: stop.signal },
    );
    await page.next();
    return async () => {
      stop.abort();
      await page.next();
      bed.clock.advance(WINDOW_BACK_MS);
    };
  }

  async function waiting(): Promise<StartedRun> {
    bed.putFlow("report", REPORT);
    const run = await started();
    await endFetch(bed, { taskId: run.taskId, status: "success" });
    await vi.waitFor(async () => {
      expect(await bed.automations.getOccurrence(run.id)).toMatchObject({
        status: "waiting",
      });
    });
    bed.putFlow("report", FETCH_ONLY);
    return run;
  }

  async function started(id = automationId): Promise<StartedRun> {
    bed.clock.advance(60_000);
    const { id: runId, task }: OccurrenceResponseDto = await runAutomation(
      bed,
      id,
    );
    if (task === null) {
      throw new Error("the run made no task");
    }
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).placeOf(task.id),
      ).resolves.not.toBeNull();
    });
    return { id: runId, taskId: task.id };
  }

  async function ended(
    status: "failed" | "success",
    run?: StartedRun,
  ): Promise<StartedRun> {
    const { id, taskId } = run ?? (await started());
    bed.clock.advance(1000);
    await endFetch(bed, { taskId, status });
    await vi.waitFor(async () => {
      expect(await bed.automations.getOccurrence(id)).toMatchObject({
        status: status === "success" ? "done" : "failed",
      });
    });
    return { id, taskId };
  }

  function isArchivedSoon({ taskId }: StartedRun): Promise<boolean> {
    return vi.waitUntil(() => tasks.isArchived(taskId));
  }

  async function looked(): Promise<void> {
    await bed.automations.recovered();
    bed.clock.advance(WINDOW_BACK_MS);
    await bed.module.get(OccurrenceArchiveService).archiveFinished();
  }

  async function isKept({ taskId }: StartedRun): Promise<boolean> {
    await looked();
    return !(await tasks.isArchived(taskId));
  }

  it("archives the task of a run that succeeds, and removes its worktree", async () => {
    const run = await ended("success");

    expect(await isArchivedSoon(run)).toBe(true);

    await bed.module.get(ArchiveService).settled(run.taskId);
    expect(worktreePaths()).toEqual([]);
    expect(await bed.automations.getOccurrence(run.id)).toMatchObject({
      status: "done",
      task: { id: run.taskId, place: "archived" },
    });
  });

  it("leaves no task and no worktree after thirty runs that succeed", async () => {
    for (let count = 0; count < 30; count += 1) {
      expect(await isArchivedSoon(await ended("success"))).toBe(true);
    }

    const archives = bed.module.get(ArchiveService);
    const archived = await tasks.summaries();
    await Promise.all(archived.map(({ taskId }) => archives.settled(taskId)));
    expect(await tasks.liveIds()).toEqual([]);
    expect(archived).toHaveLength(30);
    expect(worktreePaths()).toEqual([]);
  });

  it("tells whoever follows the automations which task it archived", async () => {
    const stop = new AbortController();
    const told: string[] = [];
    const following = (async () => {
      for await (const { archivedTaskIds } of bed.automations.watch({
        signal: stop.signal,
      })) {
        told.push(...archivedTaskIds);
      }
    })();

    const run = await ended("success");
    await vi.waitFor(() => {
      expect(told).toEqual([run.taskId]);
    });

    stop.abort();
    await following;
  });

  it("keeps the task of a run that failed", async () => {
    expect(await isKept(await ended("failed"))).toBe(true);
  });

  it("archives a run that failed once a later run succeeds", async () => {
    const failed = await ended("failed");

    expect(await isArchivedSoon(await ended("success"))).toBe(true);

    expect(await isArchivedSoon(failed)).toBe(true);
  });

  it("keeps a run that failed when only an earlier run succeeds after it", async () => {
    const earlier = await waiting();
    const failed = await ended("failed");
    bed.clock.advance(1000);

    const [asking] = await bed.flows.taskRuns([earlier.taskId]);
    await answerStepOf(bed.module, {
      runId: asking?.runId ?? "",
      seq: asking?.currentSeq ?? 0,
      answer: "ok",
      fields: {},
    });

    expect(await isArchivedSoon(earlier)).toBe(true);

    expect(await isKept(failed)).toBe(true);
  });

  it("keeps a run that failed when a run of another automation succeeds", async () => {
    const failed = await ended("failed");
    const other = await createAutomation(bed, { name: "Other" });

    expect(
      await isArchivedSoon(await ended("success", await started(other.id))),
    ).toBe(true);

    expect(await isKept(failed)).toBe(true);
  });

  it("never touches a run that waits", async () => {
    const run = await waiting();

    expect(await isArchivedSoon(await ended("success"))).toBe(true);

    expect(await isKept(run)).toBe(true);
  });

  it("no longer archives the runs of a removed automation", async () => {
    const run = await started();
    await bed.automations.remove(automationId);

    expect(await isKept(await ended("success", run))).toBe(true);
  });

  it("waits for a session of the task to be done", async () => {
    const run = await started();
    const busy = vi
      .spyOn(bed.module.get(SessionService), "busyIn")
      .mockResolvedValue({ id: "busy" } as never);
    expect(await isKept(await ended("success", run))).toBe(true);

    busy.mockRestore();
    await looked();

    expect(await isArchivedSoon(run)).toBe(true);
  });

  it("waits for another run of the task", async () => {
    const run = await started();
    const leave = await shownPage(run);
    await ended("success", run);
    const taskRuns = bed.flows.taskRuns.bind(bed.flows);
    const other = vi
      .spyOn(bed.flows, "taskRuns")
      .mockImplementation(async (taskIds) =>
        (await taskRuns(taskIds)).flatMap((known) => [
          known,
          { ...known, runId: "other", status: "running" as const },
        ]),
      );
    await leave();
    expect(await isKept(run)).toBe(true);

    other.mockRestore();
    await looked();

    expect(await isArchivedSoon(run)).toBe(true);
  });

  it("never archives again a task the user restored", async () => {
    const run = await ended("success");
    expect(await isArchivedSoon(run)).toBe(true);

    await bed.module.get(ArchiveService).restore(run.taskId);
    await bed.module.get(ArchiveService).restoreSettled(run.taskId);
    expect(await isArchivedSoon(await ended("success"))).toBe(true);

    expect(await isKept(run)).toBe(true);
  });

  it("never archives again a task restored while nobody noted its archiving", async () => {
    const run = await ended("failed");
    const archives = bed.module.get(ArchiveService);
    await archives.archive(run.taskId);
    await archives.restore(run.taskId);

    expect(await isArchivedSoon(await ended("success"))).toBe(true);

    expect(await isKept(run)).toBe(true);
  });

  it("archives at the next start a run whose success was not acted on", async () => {
    const cut = vi
      .spyOn(bed.module.get(ArchiveService), "archiveUnattended")
      .mockRejectedValue(new Error("the app stopped here"));
    const run = await ended("success");
    expect(await tasks.isArchived(run.taskId)).toBe(false);
    cut.mockRestore();

    await reopenTasks(bed.module);
    await looked();

    expect(await isArchivedSoon(run)).toBe(true);
  });

  it("leaves a run archived just before the app stopped restored for good", async () => {
    const run = await ended("failed");
    const noted = vi
      .spyOn(bed.module.get(TaskService), "placesOf")
      .mockResolvedValue(new Map());
    await bed.module.get(ArchiveService).archive(run.taskId);
    noted.mockRestore();

    await looked();
    await bed.module.get(ArchiveService).restore(run.taskId);
    expect(await isArchivedSoon(await ended("success"))).toBe(true);

    expect(await isKept(run)).toBe(true);
  });

  it("waits for the user to leave the page of the task", async () => {
    const run = await started();
    const leave = await shownPage(run);
    expect(await isKept(await ended("success", run))).toBe(true);

    await leave();

    expect(await isArchivedSoon(run)).toBe(true);
  });

  it("leaves the page time to come back when the window reloads", async () => {
    const run = await started();
    const stop = new AbortController();
    const page = bed.automations.watchShownTask(
      { taskId: run.taskId },
      { signal: stop.signal },
    );
    await page.next();
    stop.abort();
    await page.next();
    bed.clock.advance(WINDOW_BACK_MS - 1500);
    const leave = await shownPage(run);
    expect(await isKept(await ended("success", run))).toBe(true);

    await leave();

    expect(await isArchivedSoon(run)).toBe(true);
  });

  it("leaves the windows time to say what they show when the app starts", async () => {
    const run = await started();
    const cut = vi
      .spyOn(bed.module.get(ArchiveService), "archiveUnattended")
      .mockRejectedValue(new Error("the app stopped here"));
    await ended("success", run);
    cut.mockRestore();

    await bed.automations.recovered();
    await bed.module.get(OccurrenceArchiveService).archiveFinished();
    expect(await tasks.isArchived(run.taskId)).toBe(false);

    bed.clock.advance(WINDOW_BACK_MS);
    expect(await isArchivedSoon(run)).toBe(true);
  });

  it("keeps a task whose repository is gone", async () => {
    const run = await started();
    vi.spyOn(bed.module.get(RepoService), "get").mockRejectedValue(
      new RepoGoneException("gone"),
    );

    expect(await isKept(await ended("success", run))).toBe(true);
  });

  it("keeps the uncommitted files of the task it archives", async () => {
    const run = await started();
    const keep = vi.spyOn(bed.module.get(WorktreeService), "keepUncommitted");

    expect(await isArchivedSoon(await ended("success", run))).toBe(true);
    await bed.module.get(ArchiveService).settled(run.taskId);

    expect(keep).toHaveBeenCalledOnce();
  });

  it("keeps a task whose uncommitted files cannot be read", async () => {
    const run = await started();
    vi.spyOn(bed.git, "uncommitted").mockRejectedValue(new Error("locked"));

    expect(await isKept(await ended("success", run))).toBe(true);
  });

  it("keeps a task whose teardown the user never allowed", async () => {
    const run = await started();
    const place = await bed.module.get(WorktreeService).placeOf(run.taskId);
    fakeScriptsOf(bed.module).scripts.write(
      `${place?.path ?? ""}/.verdikt/teardown.sh`,
      TEARDOWN,
    );

    expect(await isKept(await ended("success", run))).toBe(true);
  });
});
