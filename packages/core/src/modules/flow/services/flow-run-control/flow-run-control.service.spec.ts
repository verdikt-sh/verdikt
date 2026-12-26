import { EventBus, ofType } from "@nestjs/cqrs";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowAskClosedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-closed.event";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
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
const DONE_REPLY = "The build is done.\n\n<verdikt-step-done/>";
const CHECK = "#!/bin/sh\nexit 0\n";

const CHECKED = `steps:
  - skill: implement
    then: goes-on
  - run: ./scripts/check.sh
  - skill: review
`;

const LANES = `steps:
  - run: ./scripts/check.sh
    id: try
    workspace: own
    foreach: |
      api
      ui
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one?
    merge: winner
`;

const ASKED = `version: 2
steps:
  - ask: Which scope?
  - skill: review
`;

describe("FlowRunControlService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let control: FlowRunControlService;
  let hookToken: string;
  let scriptSteps: FlowScriptStepStartedEvent[];
  let stopped: FlowRunStoppedEvent[];

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    control = bed.module.get(FlowRunControlService);
    scriptSteps = [];
    stopped = [];
    const events = bed.module.get(EventBus);
    events
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scriptSteps.push(event));
    events
      .pipe(ofType(FlowRunStoppedEvent))
      .subscribe((event) => stopped.push(event));
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "checked", text: CHECKED },
      { name: "asked", text: ASKED },
      { name: "lanes", text: LANES },
    ]);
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

  function runOf(sessionId = SESSION_ID) {
    return bed.queries.execute(new GetFlowRunQuery({ sessionId }));
  }

  async function onScript(): Promise<string> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/checked add a button",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    await bed.module
      .get(SessionService)
      .start({ sessionId: SESSION_ID }, (start) => {
        hookToken = start.env.VERDIKT_HOOK_TOKEN ?? "";
        return Promise.resolve(null);
      });
    bed.receiver.deliver({
      token: hookToken,
      event: "Stop",
      body: { last_assistant_message: DONE_REPLY },
    });
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(1);
    });
    return scriptSteps[0]?.props.runId ?? "";
  }

  async function failedOnScript(): Promise<string> {
    const runId = await onScript();
    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "failed",
      outputs: {},
    });
    return runId;
  }

  function statusesOf(runId: string) {
    const db = bed.module.get<symbol, FlowDb>(FLOW_DB);
    return Promise.all([
      db
        .selectFrom("flow_run")
        .select(["status", "paused_at"])
        .where("id", "=", runId)
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("flow_run_step")
        .select(["seq", "session_id", "status", "round"])
        .where("run_id", "=", runId)
        .orderBy("seq")
        .execute(),
    ]);
  }

  it("closes the ask of a suspended step when the run restarts, so its notify script is stopped", async () => {
    const closed: FlowAskClosedEvent[] = [];
    const suspended: FlowStepSuspendedEvent[] = [];
    const events = bed.module.get(EventBus);
    events
      .pipe(ofType(FlowAskClosedEvent))
      .subscribe((event) => closed.push(event));
    events
      .pipe(ofType(FlowStepSuspendedEvent))
      .subscribe((event) => suspended.push(event));
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/asked add a button",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(() => {
      expect(suspended).toHaveLength(1);
    });
    const runId = suspended[0]?.props.runId ?? "";

    await control.restart({ runId, index: 0, args: null });

    expect(closed.map((event) => event.props.seq)).toEqual([0]);
  });

  it("skips a failed script step: it reads as skipped, and the step after it starts in a new session", async () => {
    const runId = await failedOnScript();
    const steps = vi.spyOn(bed.module.get(SessionService), "startStep");

    const target = await control.skip({ runId, seq: 1 });

    const [run, rows] = await statusesOf(runId);
    expect(run.status).toBe("running");
    expect(rows.map(({ status }) => status)).toEqual([
      "success",
      "canceled",
      "running",
    ]);
    expect(target).toEqual({ kind: "session", sessionId: rows[2]?.session_id });
    expect(steps).toHaveBeenCalledWith(SESSION_ID, {
      sessionId: rows[2]?.session_id,
      laneId: null,
      step: expect.objectContaining({ seq: 2, prompt: "/review add a button" }),
    });
    await expect(flows.runStep({ runId, seq: 2 })).resolves.toMatchObject({
      run: {
        steps: [
          { status: "success" },
          { status: "skipped" },
          { status: "running" },
        ],
      },
    });
    await expect(control.skip({ runId, seq: 2 })).resolves.toBeNull();
  });

  it("restarts the run from its first step with the input it is given, keeping the old round", async () => {
    const runId = await failedOnScript();
    const steps = vi.spyOn(bed.module.get(SessionService), "startStep");

    const target = await control.restart({
      runId,
      index: 0,
      args: "try the other fix",
    });

    const [run, rows] = await statusesOf(runId);
    expect(run.status).toBe("running");
    expect(rows.map(({ status, round }) => [status, round])).toEqual([
      ["success", 0],
      ["failed", 0],
      ["running", 1],
    ]);
    expect(target).toEqual({ kind: "session", sessionId: rows[2]?.session_id });
    expect(steps).toHaveBeenCalledWith(SESSION_ID, {
      sessionId: rows[2]?.session_id,
      laneId: null,
      step: expect.objectContaining({
        seq: 2,
        prompt: "/implement try the other fix",
      }),
    });
    await expect(
      control.restart({ runId, index: 0, args: null }),
    ).resolves.toBeNull();
  });

  it("restarts from the script step in a new step run, so the script reads a new step run id", async () => {
    const runId = await failedOnScript();

    await control.restart({ runId, index: 1, args: "ignored" });

    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(2);
    });
    expect(scriptSteps[1]?.props).toMatchObject({ seq: 2, round: 1 });
  });

  it("pauses before the next step, then resumes it", async () => {
    const runId = await onScript();

    await expect(control.pause(runId)).resolves.toBe(true);
    await expect(control.pause(runId)).resolves.toBe(false);
    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "success",
      outputs: {},
    });

    const [paused, before] = await statusesOf(runId);
    expect(paused.paused_at).not.toBeNull();
    expect(before.map(({ status }) => status)).toEqual(["success", "success"]);
    await expect(flows.runStep({ runId, seq: 1 })).resolves.toMatchObject({
      run: { paused: true, stop: { kind: "paused" } },
    });

    const target = await control.resume(runId);

    const [resumed, rows] = await statusesOf(runId);
    expect(resumed.paused_at).toBeNull();
    expect(rows.map(({ status }) => status)).toEqual([
      "success",
      "success",
      "running",
    ]);
    expect(target).toEqual({ kind: "session", sessionId: rows[2]?.session_id });
    await expect(control.resume(runId)).resolves.toBeNull();
  });

  it("refuses Retry on a lane while the lanes of a paused run are set aside after a Skip", async () => {
    const asked: FlowVariantsStartingEvent[] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowVariantsStartingEvent))
      .subscribe((event) => asked.push(event));
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/lanes",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(() => {
      expect(asked).toHaveLength(1);
    });
    const runId = asked[0]?.props.runId ?? "";
    await flows.variantsReady({
      runId,
      seq: 0,
      outcome: { kind: "lanes", commit: "c0", failed: [] },
    });
    const ends = { runId, outputs: {} };
    await flows.scriptStepEnded({ ...ends, seq: 1, status: "failed" });
    await flows.scriptStepEnded({ ...ends, seq: 2, status: "success" });
    await flows.variantSetAside({
      runId,
      seq: 0,
      outcome: { kind: "failed", reason: "git refused" },
    });
    await control.pause(runId);
    await control.skip({ runId, seq: 1 });
    const started = scriptSteps.length;

    await expect(flows.rerunStep({ runId, seq: 1 })).resolves.toBeNull();

    const [, rows] = await statusesOf(runId);
    expect(rows.map(({ status }) => status)).toEqual([
      "running",
      "failed",
      "success",
    ]);
    expect(scriptSteps).toHaveLength(started);
  });

  it("stops the run: its running step and the run end canceled, and its scripts are told to stop", async () => {
    const runId = await onScript();

    await expect(control.stop(runId)).resolves.toBe(true);

    const [run, rows] = await statusesOf(runId);
    expect(run.status).toBe("canceled");
    expect(rows.map(({ status }) => status)).toEqual(["success", "canceled"]);
    expect(stopped.map(({ props }) => props)).toEqual([
      { runId, taskId: TASK_ID },
    ]);
    await expect(control.stop(runId)).resolves.toBe(false);
  });

  it("does nothing for a run it does not know", async () => {
    await expect(control.skip({ runId: "nope", seq: 0 })).resolves.toBeNull();
    await expect(control.pause("nope")).resolves.toBe(false);
    await expect(control.stop("nope")).resolves.toBe(false);
  });
});
