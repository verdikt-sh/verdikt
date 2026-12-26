import { ofType } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { IN_APP_ANSWERER } from "@repo/core/modules/flow/domain/flow/answerer.types";
import {
  FlowService,
  type StepTarget,
} from "@repo/core/modules/flow/flow.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";
import { FlowStepOutputService } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootFlows,
  conversationBegun,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
  storedSession,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const CHECK = "#!/bin/sh\nexit 0\n";
const FLOWS = [
  {
    name: "asked",
    text: "version: 2\nsteps:\n  - ask: Which scope?\n  - run: ./scripts/check.sh\n",
  },
  {
    name: "asked-twice",
    text: "version: 2\nsteps:\n  - ask: Which scope?\n  - ask: Which reviewer?\n",
  },
  {
    name: "approved",
    text: "version: 2\nsteps:\n  - run: ./scripts/check.sh\n    confirm: true\n",
  },
  {
    name: "checked",
    text: "version: 2\nsteps:\n  - run: ./scripts/check.sh\n  - ask: Which scope?\n",
  },
  {
    name: "compared",
    text: "steps:\n  - run: ./scripts/check.sh\n  - skill: implement\n    id: try\n    foreach: |\n      left\n      right\n  - choose: ${{ steps.try.outputs }}\n    id: pick\n    ask: Which one goes on?\n",
  },
  { name: "asks", text: "version: 2\nsteps:\n  - ask: Which scope?\n" },
  {
    name: "release",
    text: "version: 2\nsteps:\n  - flow: /asks\n  - run: ./scripts/check.sh\n",
  },
  {
    name: "ship",
    text: "steps:\n  - skill: implement\n  - run: ./scripts/check.sh\n",
  },
];

describe("a flow step answered on a task that is off", () => {
  let bed: FlowBed;
  let tasks: TaskService;
  let scripts: FlowScriptStepStartedEvent[];

  beforeEach(async () => {
    bed = await bootFlows();
    tasks = bed.module.get(TaskService);
    scripts = [];
    bed.events
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scripts.push(event));
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, FLOWS);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/check.sh": CHECK });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/check.sh",
      content: CHECK,
      fingerprint: trust.fingerprintOf(CHECK),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function launched(prompt: string): Promise<string> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID),
    });
    return vi.waitFor(async () => {
      const [run] = await bed.module.get(FlowService).taskRuns([TASK_ID]);
      expect(run).toBeDefined();
      return run?.runId ?? "";
    });
  }

  async function statusesOf(): Promise<string[]> {
    const [run] = await bed.module.get(FlowService).taskRuns([TASK_ID]);
    return run?.steps.map(({ status }) => status) ?? [];
  }

  async function lastSession(): Promise<string> {
    const [run] = await bed.module.get(FlowService).taskRuns([TASK_ID]);
    const target = run?.steps.at(-1)?.target;
    if (target?.kind !== "session") {
      throw new Error("the step has no session yet");
    }
    return target.sessionId;
  }

  async function interrupted(
    runId: string,
    { talked }: { talked: boolean } = { talked: true },
  ): Promise<string> {
    const [run] = await bed.module.get(FlowService).taskRuns([TASK_ID]);
    const target = run?.steps[0]?.target;
    const sessionId = target?.kind === "session" ? target.sessionId : "";
    await bed.module
      .get(SessionService)
      .start({ sessionId }, () => Promise.resolve(null));
    if (talked) {
      await conversationBegun(bed, sessionId);
    }
    await bed.module.get(FlowRunRecoveryService).recovered(runId);
    await tasks.turnOff(TASK_ID);
    return sessionId;
  }

  it("turns the task on when its question is answered, and the next step runs", async () => {
    const runId = await launched("/asked add a button");
    await tasks.turnOff(TASK_ID);

    await bed.module.get(FlowStepAnswerService).answered({
      runId,
      seq: 0,
      answer: "ok",
      fields: {},
      answerer: IN_APP_ANSWERER,
    });

    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    expect(scripts.map(({ props }) => props.seq)).toEqual([1]);
  });

  it("turns the task on when the answer ends a sub-flow, and the next step of the flow above runs", async () => {
    await launched("/release add a button");
    const sub = await vi.waitFor(async () => {
      const [run] = await bed.module.get(FlowService).taskRuns([TASK_ID]);
      const child = run?.steps[0]?.sub ?? null;
      expect(child?.status).toBe("suspended");
      return child?.runId ?? "";
    });
    await tasks.turnOff(TASK_ID);

    await bed.module.get(FlowStepAnswerService).answered({
      runId: sub,
      seq: 0,
      answer: "ok",
      fields: {},
      answerer: IN_APP_ANSWERER,
    });

    await vi.waitFor(() => {
      expect(scripts.map(({ props }) => props.seq)).toEqual([1]);
    });
    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
  });

  it("turns the task on when the answer leads to another question", async () => {
    const runId = await launched("/asked-twice add a button");
    await tasks.turnOff(TASK_ID);

    await bed.module.get(FlowStepAnswerService).answered({
      runId,
      seq: 0,
      answer: "ok",
      fields: {},
      answerer: IN_APP_ANSWERER,
    });

    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
  });

  it("turns the task on at Next step, and the next step runs", async () => {
    await launched("/ship add a button");
    const sessionId = await lastSession();
    await tasks.turnOff(TASK_ID);

    await bed.module.get(FlowService).next({ sessionId, fromStep: 0 });

    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    expect(scripts.map(({ props }) => props.seq)).toEqual([1]);
  });

  it("turns the task on when its step is approved, and the step runs", async () => {
    const runId = await launched("/approved add a button");
    await tasks.turnOff(TASK_ID);

    await bed.module
      .get(FlowStepAnswerService)
      .approved({ runId, seq: 0, answerer: IN_APP_ANSWERER });

    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    expect(scripts.map(({ props }) => props.seq)).toEqual([0]);
  });

  it("turns the task on when a step of a paused run is retried, and the step runs", async () => {
    const runId = await launched("/checked add a button");
    const control = bed.module.get(FlowRunControlService);
    await control.pause(runId);
    await bed.module.get(FlowRunRecoveryService).recovered(runId);
    await tasks.turnOff(TASK_ID);

    await bed.module.get(FlowStepOutputService).rerun({ runId, seq: 0 });

    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    expect(scripts.map(({ props }) => props.seq)).toEqual([0, 0]);
  });

  it("leaves the task off when a step of a paused run is skipped", async () => {
    const runId = await launched("/checked add a button");
    const control = bed.module.get(FlowRunControlService);
    await control.pause(runId);
    await bed.module.get(FlowRunRecoveryService).recovered(runId);
    await tasks.turnOff(TASK_ID);

    await control.skip({ runId, seq: 0 });

    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("off");
  });

  it("interrupts the variant its task turns off, ruling none out, and fails one whose session alone is turned off", async () => {
    const runId = await launched("/compared add a button");
    const flows = bed.module.get(FlowService);
    await flows.scriptStepEnded({
      runId,
      seq: 0,
      status: "success",
      outputs: {},
    });
    const sessionId = await vi.waitFor(() => lastSession());
    await tasks.turnOff(TASK_ID);

    await flows.sessionTurnedOff(sessionId);

    await expect(statusesOf()).resolves.toEqual(["success", "interrupted"]);
    await bed.module.get(FlowStepOutputService).rerun({ runId, seq: 2 });
    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    await flows.sessionTurnedOff(await lastSession());
    expect((await statusesOf())[1]).toBe("failed");
  });

  it("interrupts an agent step its task turns off, with Continue, and fails one whose session alone is turned off", async () => {
    const runId = await launched("/ship add a button");
    const flows = bed.module.get(FlowService);
    const sessionId = await lastSession();
    await bed.module
      .get(SessionService)
      .start({ sessionId }, () => Promise.resolve(null));
    await conversationBegun(bed, sessionId);
    await tasks.turnOff(TASK_ID);

    await flows.sessionTurnedOff(sessionId);

    const view = await flows.runStep({ runId, seq: 0 });
    expect(view?.run).toMatchObject({
      status: "interrupted",
      continues: true,
      stop: null,
    });
    await bed.module.get(FlowRunControlService).continue({ runId, seq: 0 });
    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    await expect(statusesOf()).resolves.toEqual(["running"]);
    await flows.sessionTurnedOff(sessionId);
    await expect(statusesOf()).resolves.toEqual(["failed"]);
  });

  it("interrupts a script step alone whose script its task stops, and Retry plays it to the next step", async () => {
    const runId = await launched("/checked add a button");
    const flows = bed.module.get(FlowService);
    await tasks.turnOff(TASK_ID);

    await flows.scriptStepEnded({
      runId,
      seq: 0,
      status: "failed",
      outputs: {},
      stopped: true,
    });

    const view = await flows.runStep({ runId, seq: 0 });
    expect(view?.run).toMatchObject({ status: "interrupted", stop: null });
    await expect(statusesOf()).resolves.toEqual(["interrupted"]);

    await bed.module.get(FlowStepOutputService).rerun({ runId, seq: 0 });
    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    await flows.scriptStepEnded({
      runId,
      seq: 0,
      status: "success",
      outputs: {},
    });
    await expect(statusesOf()).resolves.toEqual(["success", "suspended"]);
  });

  it("interrupts a script its task stopped, though the task is on again before the script is gone", async () => {
    const runId = await launched("/checked add a button");

    await bed.module.get(FlowService).scriptStepEnded({
      runId,
      seq: 0,
      status: "failed",
      outputs: {},
      stopped: true,
    });

    await expect(statusesOf()).resolves.toEqual(["interrupted"]);
  });

  it("fails a script step whose script ends on an error", async () => {
    const runId = await launched("/checked add a button");

    await bed.module.get(FlowService).scriptStepEnded({
      runId,
      seq: 0,
      status: "failed",
      outputs: {},
    });

    await expect(statusesOf()).resolves.toEqual(["failed"]);
  });

  it("offers no Continue on an agent step cut before its session first started", async () => {
    const runId = await launched("/ship add a button");
    await bed.module.get(FlowRunRecoveryService).recovered(runId);

    const view = await bed.module.get(FlowService).runStep({ runId, seq: 0 });

    expect(view?.run).toMatchObject({
      status: "interrupted",
      continues: false,
    });
  });

  it("asks nothing again when the task turned on by its answer opens", async () => {
    const runId = await launched("/asked add a button");
    await tasks.turnOff(TASK_ID);
    const answers = bed.module.get(FlowStepAnswerService);
    const answered = answers.answered({
      runId,
      seq: 0,
      answer: "ok",
      fields: {},
      answerer: IN_APP_ANSWERER,
    });
    const opened = answers.openedAgain(TASK_ID);

    await expect(answered).resolves.toBe(true);
    await opened;

    const [run] = await bed.module.get(FlowService).taskRuns([TASK_ID]);
    expect(run?.currentSeq).toBe(1);
  });

  it("continues an interrupted agent step in the same session, its conversation taken up where it was", async () => {
    const runId = await launched("/ship add a button");
    const sessionId = await interrupted(runId);
    await expect(statusesOf()).resolves.toEqual(["interrupted"]);

    const target: StepTarget | null = await bed.module
      .get(FlowRunControlService)
      .continue({ runId, seq: 0 });

    expect(target).toEqual({ kind: "session", sessionId });
    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    await expect(statusesOf()).resolves.toEqual(["running"]);
    const session = await storedSession(bed, sessionId);
    expect(session?.isOn()).toBe(true);
    expect(session?.started).toBe(true);
    expect(session?.pendingPrompt).toMatch(/Continue where you left off/u);
  });

  it("fails the step with its reason when its conversation is gone, so that Retry starts over", async () => {
    const runId = await launched("/ship add a button");
    const sessionId = await interrupted(runId);
    vi.spyOn(
      bed.module.get(SessionService),
      "continueStep",
    ).mockRejectedValueOnce(new Error("the conversation is gone"));

    await bed.module.get(FlowRunControlService).continue({ runId, seq: 0 });

    const view = await bed.module.get(FlowService).runStep({ runId, seq: 0 });
    expect(view?.run.stop).toEqual({ kind: "failed" });
    await expect(storedSession(bed, sessionId)).resolves.not.toBeNull();
    await expect(
      bed.module.get(FlowStepOutputService).rerun({ runId, seq: 0 }),
    ).resolves.toMatchObject({ kind: "session" });
  });

  it("keeps the earlier attempt when the app stopped before the session of a Retry was created", async () => {
    const runId = await launched("/ship add a button");
    const sessionId = await interrupted(runId);
    const runs = bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    const run = await runs.getById(runId);
    run?.rerun({
      seq: 0,
      sessionId: "0190a3c2-7b1e-7c00-8000-0000000000aa",
      at: new Date(),
    });
    await runs.save(run ?? []);

    await bed.module.get(FlowRunRecoveryService).recovered(runId);

    const kept = await runs.getById(runId);
    expect(kept?.stepAt(0)?.earlier).toMatchObject([
      { sessionId, status: "interrupted" },
    ]);
    const view = await bed.module.get(FlowService).runStep({ runId, seq: 0 });
    expect(view?.run).toMatchObject({
      status: "interrupted",
      continues: false,
    });
  });

  it("offers no Continue when the agent stopped before its conversation began, and Retry starts one", async () => {
    const runId = await launched("/ship add a button");
    await interrupted(runId, { talked: false });

    const view = await bed.module.get(FlowService).runStep({ runId, seq: 0 });
    expect(view?.run).toMatchObject({
      status: "interrupted",
      continues: false,
    });
    await expect(
      bed.module.get(FlowRunControlService).continue({ runId, seq: 0 }),
    ).resolves.toBeNull();
    await expect(
      bed.module.get(FlowStepOutputService).rerun({ runId, seq: 0 }),
    ).resolves.toMatchObject({ kind: "session" });
  });

  it("offers Continue on an interrupted agent step only", async () => {
    const runId = await launched("/ship add a button");
    const flows = bed.module.get(FlowService);
    const offered = async (seq: number) =>
      (await flows.runStep({ runId, seq }))?.run.continues;
    await expect(offered(0)).resolves.toBe(false);

    await interrupted(runId);

    await expect(offered(0)).resolves.toBe(true);
    await vi.waitFor(async () => {
      await bed.module.get(FlowRunControlService).skip({ runId, seq: 0 });
      expect(scripts).toHaveLength(1);
    });
    await bed.module.get(FlowRunRecoveryService).recovered(runId);
    await expect(statusesOf()).resolves.toEqual(["canceled", "interrupted"]);
    await expect(offered(1)).resolves.toBe(false);
    await expect(
      bed.module.get(FlowRunControlService).continue({ runId, seq: 1 }),
    ).resolves.toBeNull();
  });
});
