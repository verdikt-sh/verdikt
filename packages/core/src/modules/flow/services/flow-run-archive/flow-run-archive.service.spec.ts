import { EventBus, ofType } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowWorktreeNotBackException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { IN_APP_ANSWERER } from "@repo/core/modules/flow/domain/flow/answerer.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import {
  FLOW_STOP_TIMINGS,
  type FlowStopTimings,
} from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.config";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const NEVER = new AbortController().signal;

const ASK = `steps:
  - skill: implement
  - ask: Who reviews this?
    id: ask
    fields:
      reviewer: { label: Reviewer, required: true }
`;

const CONFIRM = `steps:
  - skill: implement
  - skill: review
    confirm: true
`;

const PAIR = `steps:
  - skill: implement
  - skill: review
`;

const PARENT = `steps:
  - skill: implement
  - flow: /pair
`;

const LANES = `steps:
  - skill: implement
  - skill: review
    id: parts
    foreach: |
      api
      web
    workspace: own
    state: [state.json]
  - merge: all
`;

describe("FlowRunArchiveService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let sessions: SessionService;
  let told: object[];
  let timings: { -readonly [Key in keyof FlowStopTimings]: number };

  beforeEach(async () => {
    timings = { clearWaitMs: 100, putAwayWaitMs: 60_000, shutdownWaitMs: 50 };
    bed = await bootFlows({
      overrides: [{ provide: FLOW_STOP_TIMINGS, useValue: timings }],
    });
    flows = bed.module.get(FlowService);
    sessions = bed.module.get(SessionService);
    told = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowRunEndedEvent, FlowStepFailedEvent))
      .subscribe((event) => told.push(event));
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ask", text: ASK },
      { name: "confirm", text: CONFIRM },
      { name: "pair", text: PAIR },
      { name: "parent", text: PARENT },
      { name: "lanes", text: LANES },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function runs(): FlowRunRepositoryPort {
    return bed.module.get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
  }

  async function stored(): Promise<FlowRunAggregate[]> {
    const all = await runs().ofTasks([TASK_ID]);
    return Promise.all(
      all.flatMap(async ({ id }) => {
        const children = await runs().childrenOf([id]);
        return [id, ...children.map((child) => child.id)];
      }),
    ).then(async (ids) => {
      const found = await Promise.all(
        [...new Set(ids.flat())].map((id) => runs().getById(id)),
      );
      return found.flatMap((run) => (run === null ? [] : [run]));
    });
  }

  async function shown() {
    return (await stored()).map((run) => ({
      run: run.status,
      steps: run.steps.map(({ status }) => status),
    }));
  }

  async function launched(prompt: string): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(stored()).resolves.toHaveLength(1);
      await expect(
        bed.module.get(WorktreeService).placeOf(TASK_ID),
      ).resolves.not.toBeNull();
    });
  }

  async function onSecondStep(prompt: string): Promise<void> {
    await launched(prompt);
    await flows.next({ sessionId: SESSION_ID, fromStep: 0 });
  }

  async function onLanes(): Promise<void> {
    await onSecondStep("/lanes");
    await vi.waitFor(async () => {
      const [run] = await stored();
      const ids = (run?.runningLanes() ?? []).map(({ sessionId }) => sessionId);
      const titles = await Promise.all(
        ids.map((id) => sessions.titleOf(id ?? "")),
      );
      expect(titles).toEqual([expect.any(String), expect.any(String)]);
    });
  }

  function archived(): Promise<boolean> {
    return bed.module.get(TaskService).archive(TASK_ID, { documents: null });
  }

  function putAway(): Promise<boolean> {
    return flows.putRunsAway(TASK_ID, { resumed: false, signal: NEVER });
  }

  async function onSessions(): Promise<string[]> {
    const views = (await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? [];
    return views.flatMap(({ id, state }) => (state === "on" ? [id] : []));
  }

  it("interrupts a step at work and turns its session off, with no word of a failed step or an ended run", async () => {
    await launched("/pair a button");
    await archived();

    await expect(putAway()).resolves.toBe(true);

    await expect(shown()).resolves.toEqual([
      { run: "interrupted", steps: ["interrupted"] },
    ]);
    await expect(onSessions()).resolves.toEqual([]);
    expect(told).toEqual([]);
  });

  it.each([
    { state: "a question", prompt: "/ask a button" },
    { state: "an approval", prompt: "/confirm a button" },
  ])("leaves a run that waits for $state as it is", async ({ prompt }) => {
    await onSecondStep(prompt);
    const [before] = await stored();
    expect(before?.status).toBe("suspended");
    await archived();

    await expect(putAway()).resolves.toBe(true);
    await expect(flows.bringRunsBack(TASK_ID, NEVER)).resolves.toBe(true);

    const [after] = await stored();
    expect(after?.version).toBe(before?.version);
    expect(after?.status).toBe("suspended");
  });

  it("leaves a step that failed as it is", async () => {
    await launched("/pair a button");
    const [run] = await stored();
    await flows.stepFailed({
      runId: run?.id ?? "",
      seq: 0,
      reason: "It broke.",
      err: null,
    });
    await archived();

    await putAway();

    await expect(shown()).resolves.toEqual([
      { run: "waiting", steps: ["failed"] },
    ]);
  });

  it("keeps a run paused, with the step it was on interrupted", async () => {
    await launched("/pair a button");
    const [run] = await stored();
    await bed.module.get(FlowRunControlService).pause(run?.id ?? "");
    await archived();

    await putAway();

    const [after] = await stored();
    expect(after?.isPaused()).toBe(true);
    expect(after?.stepAt(0)?.status).toBe("interrupted");
  });

  it("interrupts the step of a sub-flow, whose parent goes on once the step is played again", async () => {
    await onSecondStep("/parent a button");
    await vi.waitFor(async () => {
      await expect(stored()).resolves.toHaveLength(2);
    });
    await archived();

    await expect(putAway()).resolves.toBe(true);

    await expect(shown()).resolves.toEqual([
      { run: "running", steps: ["success", "running"] },
      { run: "interrupted", steps: ["interrupted"] },
    ]);
    await expect(onSessions()).resolves.toEqual([]);
  });

  it("interrupts every lane of a step, and turns their sessions off", async () => {
    await onLanes();
    await archived();

    await expect(putAway()).resolves.toBe(true);

    const [run] = await stored();
    expect(run?.status).toBe("interrupted");
    expect([2, 3].map((seq) => run?.stepAt(seq)?.status)).toEqual([
      "interrupted",
      "interrupted",
    ]);
    await expect(onSessions()).resolves.toEqual([]);
  });

  it("waits for the worktrees of the lanes being made, then interrupts what they lead to", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const gate = Promise.withResolvers<void>();
    const add = worktrees.addLanes.bind(worktrees);
    const adding = vi
      .spyOn(worktrees, "addLanes")
      .mockImplementation(async (requests) => {
        await gate.promise;
        return add(requests);
      });
    await onSecondStep("/lanes");
    await vi.waitFor(() => {
      expect(adding).toHaveBeenCalled();
    });
    await archived();

    const away = putAway();
    await vi.waitFor(async () => {
      const [run] = await stored();
      expect(run?.variantRequest()?.kind).toBe("starting");
    });
    gate.resolve();

    await expect(away).resolves.toBe(true);
    const [run] = await stored();
    expect(run?.variantRequest()).toBeNull();
    expect(run?.status).toBe("interrupted");
    await expect(onSessions()).resolves.toEqual([]);
  });

  it("gives up after its wait when the worktrees of the lanes never come", async () => {
    timings.putAwayWaitMs = 100;
    vi.spyOn(bed.module.get(WorktreeService), "addLanes").mockReturnValue(
      new Promise(() => undefined),
    );
    await onSecondStep("/lanes");
    await archived();

    await expect(putAway()).resolves.toBe(false);
  });

  it("waits for a run that is switching the code of the task, and gives up when it never ends", async () => {
    await launched("/pair a button");
    await archived();
    const queue = bed.module.get(FlowRunQueueService);
    const gate = Promise.withResolvers<void>();
    void queue.startsIn(TASK_ID, () => gate.promise);

    timings.putAwayWaitMs = 100;
    await expect(putAway()).resolves.toBe(false);

    timings.putAwayWaitMs = 60_000;
    const away = putAway();
    gate.resolve();
    await expect(away).resolves.toBe(true);
    await expect(shown()).resolves.toEqual([
      { run: "interrupted", steps: ["interrupted"] },
    ]);
  });

  it("keeps the worktree while a script of a run could not be stopped, and lets it go once it is", async () => {
    await launched("/pair a button");
    await archived();

    flows.stopsScriptsWith(() => Promise.resolve(false));
    await expect(putAway()).resolves.toBe(false);

    flows.stopsScriptsWith(() => Promise.resolve(true));
    await expect(putAway()).resolves.toBe(true);
  });

  it("refuses every answer until the worktree of the task is back, paused or not, and takes it then", async () => {
    await onSecondStep("/ask a button");
    const [run] = await stored();
    const target = { runId: run?.id ?? "", seq: 1 };
    await bed.module.get(FlowRunControlService).pause(target.runId);
    let away = true;
    flows.waitsForTasksWith(() => Promise.resolve(away));
    const answer = () =>
      bed.module.get(FlowStepAnswerService).answered({
        ...target,
        answer: "ok",
        fields: { reviewer: "ana" },
        answerer: IN_APP_ANSWERER,
      });

    await expect(answer()).rejects.toThrow(FlowWorktreeNotBackException);
    away = false;

    await expect(answer()).resolves.toBe(true);
  });

  it("refuses to end the run from its approval until the worktree of the task is back", async () => {
    await onSecondStep("/confirm a button");
    const [run] = await stored();
    flows.waitsForTasksWith(() => Promise.resolve(true));

    await expect(
      bed.module.get(FlowStepAnswerService).rejected({
        runId: run?.id ?? "",
        seq: 1,
        answerer: IN_APP_ANSWERER,
      }),
    ).rejects.toThrow(FlowWorktreeNotBackException);
    await expect(stored()).resolves.toMatchObject([{ status: "suspended" }]);
  });

  it("asks again, once the task is back, for the lanes nobody made, and interrupts them", async () => {
    const requested = vi
      .spyOn(bed.module.get(FlowRunNoticeService), "variantRequested")
      .mockReturnValue(undefined);
    await onSecondStep("/lanes");
    await archived();
    await expect(
      flows.putRunsAway(TASK_ID, { resumed: true, signal: NEVER }),
    ).resolves.toBe(true);
    const [waiting] = await stored();
    expect(waiting?.variantRequest()?.kind).toBe("starting");
    requested.mockRestore();
    await bed.module.get(TaskService).restore(TASK_ID);

    await expect(flows.bringRunsBack(TASK_ID, NEVER)).resolves.toBe(true);

    const [run] = await stored();
    expect(run?.variantRequest()).toBeNull();
    expect(run?.status).toBe("interrupted");
  });

  it("tells the runs that are not over and the state their steps keep", async () => {
    await onLanes();
    const [run] = await stored();

    await expect(flows.unfinishedRunNeeds(TASK_ID)).resolves.toEqual({
      runIds: [run?.id],
      state: ["state.json"],
    });
    await bed.module.get(FlowRunControlService).stop(run?.id ?? "");
    await expect(flows.unfinishedRunNeeds(TASK_ID)).resolves.toEqual({
      runIds: [],
      state: [],
    });
  });
});
