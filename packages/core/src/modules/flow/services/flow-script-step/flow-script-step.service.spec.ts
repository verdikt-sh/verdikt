import { EventBus, ofType } from "@nestjs/cqrs";
import { SkipStepCommand } from "@repo/core/modules/flow/commands/skip-step/skip-step.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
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
    timeout: 90s
  - skill: review
`;

const CHECKED_LAST = `steps:
  - skill: implement
    then: goes-on
  - run: ./scripts/check.sh
`;

const PIPED = `steps:
  - skill: implement
    then: goes-on
  - run: ./scripts/check.sh
    id: open-pr
  - run: ./scripts/check.sh
    id: comment
`;

const CHECKED_EACH = `steps:
  - skill: implement
    then: goes-on
  - run: ./scripts/check.sh
    foreach: |
      [{"label": "deep", "skill": "deploy", "model": "haiku"}]
`;

const LOOPED = `version: 2
steps:
  - skill: implement
    then: goes-on
  - run: ./scripts/check.sh
    id: check
    on_fail: { goto: implement, max: 1 }
  - skill: review
`;

const READ = `steps:
  - skill: implement
    then: goes-on
  - run: ./scripts/check.sh
    id: check
    outputs:
      url: { type: url, required: true }
  - skill: review
    args: "look at \${{ steps.check.outputs.url }}"
`;

describe("FlowScriptStepService, through FlowService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let hookToken: string;
  let scriptSteps: FlowScriptStepStartedEvent[];

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    scriptSteps = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scriptSteps.push(event));
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "checked", text: CHECKED },
      { name: "checked-last", text: CHECKED_LAST },
      { name: "piped", text: PIPED },
      { name: "looped", text: LOOPED },
      { name: "read", text: READ },
      { name: "checked-each", text: CHECKED_EACH },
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

  async function launch(prompt: string): Promise<void> {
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
      await expect(runOf()).resolves.not.toBeNull();
    });
    await bed.module
      .get(SessionService)
      .start({ sessionId: SESSION_ID }, (start) => {
        hookToken = start.env.VERDIKT_HOOK_TOKEN ?? "";
        return Promise.resolve(null);
      });
  }

  async function tokenOf(sessionId: string): Promise<string> {
    let token = "";
    await bed.module.get(SessionService).start({ sessionId }, (start) => {
      token = start.env.VERDIKT_HOOK_TOKEN ?? "";
      return Promise.resolve(null);
    });
    return token;
  }

  async function onScript(token = hookToken, count = 1): Promise<string> {
    bed.receiver.deliver({
      token,
      event: "Stop",
      body: { last_assistant_message: DONE_REPLY },
    });
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(count);
    });
    const runId = scriptSteps[0]?.props.runId;
    if (runId === undefined) {
      throw new Error("no script step started");
    }
    return runId;
  }

  function statusesOf(runId: string) {
    const db = bed.module.get<symbol, FlowDb>(FLOW_DB);
    return Promise.all([
      db
        .selectFrom("flow_run")
        .select("status")
        .where("id", "=", runId)
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("flow_run_step")
        .select(["seq", "session_id", "status"])
        .where("run_id", "=", runId)
        .orderBy("seq")
        .execute(),
    ]);
  }

  it("starts a script step with no session and the script frozen at the launch, once the skill before it is done", async () => {
    await launch("/checked add a button");
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/check.sh": "exit 1\n" });

    const runId = await onScript();

    expect(scriptSteps[0]?.props).toEqual({
      runId,
      seq: 1,
      round: 0,
      attempt: 0,
      taskId: TASK_ID,
      flow: "checked",
      script: {
        level: "project",
        root: FLOW_BED_ROOT,
        path: "scripts/check.sh",
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/u),
        content: CHECK,
      },
      timeoutMs: 90_000,
      argument: "add a button",
      inputs: [],
      declared: null,
      secrets: [],
      steps: { implement: { outputs: {} } },
      item: null,
      runKey: "r1",
      stepId: "check",
      variant: null,
      lane: false,
    });
    await expect(runOf()).resolves.toMatchObject({
      steps: [
        { kind: "skill", skill: "implement" },
        { kind: "script", id: "check", path: "scripts/check.sh" },
        { kind: "skill", skill: "review" },
      ],
      next: { kind: "step", runId, seq: 1 },
    });
    await expect(flows.runStep({ runId, seq: 1 })).resolves.toMatchObject({
      seq: 1,
      taskId: TASK_ID,
      run: { stepIndex: 1, done: false, next: null },
    });
    await expect(flows.runStep({ runId, seq: 7 })).resolves.toBeNull();
  });

  it("starts the script of an item whose object names a skill and a model, which only a skill step takes", async () => {
    await launch("/checked-each add a button");

    await onScript();

    expect(scriptSteps[0]?.props).toMatchObject({
      seq: 2,
      item: { label: "deep", skill: "deploy", model: "haiku" },
    });
  });

  it("starts the skill after a script that ends well in a new session of the task", async () => {
    await launch("/checked add a button");
    const runId = await onScript();
    const steps = vi.spyOn(bed.module.get(SessionService), "startStep");

    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "success",
      outputs: {},
    });

    const [run, rows] = await statusesOf(runId);
    expect(run.status).toBe("running");
    expect(rows.map(({ status }) => status)).toEqual([
      "success",
      "success",
      "running",
    ]);
    expect(rows[1]?.session_id).toBeNull();
    expect(steps).toHaveBeenCalledWith(SESSION_ID, {
      sessionId: rows[2]?.session_id,
      laneId: null,
      step: expect.objectContaining({
        seq: 2,
        prompt: "/review add a button",
      }),
    });
  });

  it("keeps the outputs a script step recorded, and hands them to the script after it by step id", async () => {
    await launch("/piped add a button");
    const runId = await onScript();

    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "success",
      outputs: { pr_url: "https://github.com/acme/platform/pull/7" },
    });

    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(2);
    });
    expect(scriptSteps[1]?.props).toMatchObject({
      seq: 2,
      steps: {
        implement: { outputs: {} },
        "open-pr": {
          outputs: { pr_url: "https://github.com/acme/platform/pull/7" },
        },
      },
    });
    await expect(runOf()).resolves.toMatchObject({
      steps: [
        { kind: "skill" },
        {
          kind: "script",
          id: "open-pr",
          outputs: { pr_url: "https://github.com/acme/platform/pull/7" },
        },
        { kind: "script", id: "comment", outputs: {} },
      ],
    });
  });

  it("ends the run in success when its last step is a script that ends well", async () => {
    await launch("/checked-last add a button");
    const runId = await onScript();

    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "success",
      outputs: {},
    });

    const [run] = await statusesOf(runId);
    expect(run.status).toBe("success");
  });

  it("stops the run on the failed script, and starts no later step", async () => {
    await launch("/checked add a button");
    const runId = await onScript();

    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "failed",
      outputs: {},
    });
    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "success",
      outputs: {},
    });

    const [run, rows] = await statusesOf(runId);
    expect(run.status).toBe("waiting");
    expect(rows.map(({ status }) => status)).toEqual(["success", "failed"]);
  });

  it("follows on_fail: back to its goto step in a new session, then holds the run at the loop limit until one more round", async () => {
    await launch("/looped add a button");
    const runId = await onScript();

    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "failed",
      outputs: {},
    });

    const [looped, back] = await statusesOf(runId);
    expect(looped.status).toBe("running");
    expect(back.map(({ status }) => status)).toEqual([
      "success",
      "failed",
      "running",
    ]);
    const again = back[2]?.session_id ?? "";
    await expect(runOf(again)).resolves.toMatchObject({
      seq: 2,
      stepIndex: 0,
      upcoming: 1,
      steps: [
        { status: "running", round: 1 },
        { status: "failed", round: 0 },
        { status: null, round: 0 },
      ],
    });

    await onScript(await tokenOf(again), 2);
    expect(scriptSteps[1]?.props).toMatchObject({ seq: 3, round: 1 });
    await flows.scriptStepEnded({
      runId,
      seq: 3,
      status: "failed",
      outputs: {},
    });

    const [held] = await statusesOf(runId);
    expect(held.status).toBe("waiting");
    await expect(runOf(again)).resolves.toMatchObject({
      seq: 2,
      stop: null,
    });
    await expect(flows.runStep({ runId, seq: 3 })).resolves.toMatchObject({
      run: {
        seq: 3,
        stepIndex: 1,
        stop: { kind: "limit", max: 1, target: "implement" },
        done: false,
        upcoming: null,
      },
    });

    const target = await flows.oneMoreRound({ runId, seq: 3 });

    const [rounded, rows] = await statusesOf(runId);
    expect(rounded.status).toBe("running");
    expect(rows.map(({ status }) => status)).toEqual([
      "success",
      "failed",
      "success",
      "failed",
      "running",
    ]);
    expect(target).toEqual({
      kind: "session",
      sessionId: rows[4]?.session_id,
    });
    await expect(flows.oneMoreRound({ runId, seq: 3 })).resolves.toBeNull();
  });

  it("marks as interrupted at start-up a run whose script step was left running", async () => {
    await launch("/checked add a button");
    const runId = await onScript();

    await flows.onApplicationBootstrap();

    const [run] = await statusesOf(runId);
    expect(run.status).toBe("interrupted");
  });

  it("retries a skill step after a script whose session could not be created, from the last session there is", async () => {
    await launch("/checked add a button");
    const runId = await onScript();
    const sessions = bed.module.get(SessionService);
    const steps = vi
      .spyOn(sessions, "startStep")
      .mockRejectedValueOnce(new Error("the step could not start"));
    const ended = { runId, seq: 1, status: "success" as const, outputs: {} };

    await flows.scriptStepEnded(ended);

    const [stopped, rows] = await statusesOf(runId);
    expect(stopped.status).toBe("waiting");
    expect(rows.at(-1)).toEqual({
      seq: 2,
      session_id: null,
      status: "failed",
    });

    await expect(flows.rerunStep({ runId, seq: 2 })).resolves.toMatchObject({
      kind: "session",
    });
    expect(steps).toHaveBeenLastCalledWith(SESSION_ID, expect.anything());
    const [again] = await statusesOf(runId);
    expect(again.status).toBe("running");
  });

  it("interrupts at start-up a skill step after a script whose session was never created, the script keeping its result", async () => {
    await launch("/checked add a button");
    const runId = await onScript();
    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    const run = await repository.getById(runId);
    run?.scriptEnded({
      seq: 1,
      status: "success",
      outputs: {},
      nextSessionId: "lost-session",
      at: new Date(),
    });
    if (run === null) {
      throw new Error("the run is not stored");
    }
    await repository.save(run);

    await flows.onApplicationBootstrap();

    const [stopped, rows] = await statusesOf(runId);
    expect(stopped.status).toBe("interrupted");
    expect(rows).toEqual([
      { seq: 0, session_id: SESSION_ID, status: "success" },
      { seq: 1, session_id: null, status: "success" },
      { seq: 2, session_id: null, status: "interrupted" },
    ]);
    await expect(flows.rerunStep({ runId, seq: 2 })).resolves.toMatchObject({
      kind: "session",
    });
  });

  it("leaves at start-up a run on its needs stop", async () => {
    await launch("/read add a button");
    const runId = await onScript();
    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "failed",
      outputs: {},
    });
    await bed.commands.execute(
      new SkipStepCommand({ runId, seq: 1, to: null }),
    );
    const stopped = await statusesOf(runId);
    expect(stopped[1].map(({ status }) => status)).toEqual([
      "success",
      "canceled",
      "failed",
    ]);

    await flows.onApplicationBootstrap();

    await expect(statusesOf(runId)).resolves.toEqual(stopped);
  });
});
