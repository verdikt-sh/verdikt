import { EventBus, ofType } from "@nestjs/cqrs";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import {
  SessionService,
  type SessionStart,
} from "@repo/core/modules/session/session.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { FAKE_CODEX, fakeShellOf } from "@repo/core/test-utils/codex-testing";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  firstSessionOf,
  WITH_COMMAND,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const DONE_REPLY = "The pull request is open.\n\n<verdikt-step-done/>";
const CHECK = "#!/bin/sh\nexit 0\n";
const PR_URL = "https://github.com/acme/platform/pull/7";

const SHIP = `steps:
  - skill: implement
    id: impl
    then: goes-on
    outputs:
      pr_url: { type: url, required: true }
  - skill: review
    args: \${{ steps.impl.outputs.pr_url }}
`;

const CHECKED = `steps:
  - skill: implement
    then: goes-on
  - run: ./scripts/check.sh
    outputs:
      outcome: { type: text, required: true }
  - skill: review
`;

const FORKED = `steps:
  - run: ./scripts/check.sh
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one ships?
`;

const CODEXED = `steps:
  - skill: implement
    then: goes-on
  - skill: review
    agent: codex
    then: goes-on
    outputs:
      verdict: { type: text, required: true }
      pr_url: { type: url, required: true }
  - skill: ship
`;

async function startedAs(
  sessions: SessionService,
  sessionId: string,
): Promise<SessionStart> {
  const seen = Promise.withResolvers<SessionStart>();
  await sessions.start({ sessionId }, (start) => {
    seen.resolve(start);
    return Promise.resolve(null);
  });
  return seen.promise;
}

describe("FlowStepOutputService, through FlowService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let hookToken: string;
  let scriptSteps: FlowScriptStepStartedEvent[];

  beforeEach(async () => {
    bed = await bootFlows({ env: WITH_COMMAND });
    flows = bed.module.get(FlowService);
    scriptSteps = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scriptSteps.push(event));
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
      { folder: "ship", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "checked", text: CHECKED },
      { name: "codexed", text: CODEXED },
      { name: "forked", text: FORKED },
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

  async function launch(prompt: string): Promise<string> {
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
    const run = await runOf();
    return run?.runId ?? "";
  }

  function stepsOf(runId: string) {
    return bed.module
      .get<symbol, FlowDb>(FLOW_DB)
      .selectFrom("flow_run_step")
      .select(["seq", "session_id", "status", "output_json"])
      .where("run_id", "=", runId)
      .orderBy("seq")
      .execute();
  }

  function doneReply(): void {
    bed.receiver.deliver({
      token: hookToken,
      event: "Stop",
      body: { last_assistant_message: DONE_REPLY },
    });
  }

  it("records the output a step's session posts, and hands it to the step after it", async () => {
    const runId = await launch("/ship NW-482");
    const steps = vi.spyOn(bed.module.get(SessionService), "startStep");

    await expect(
      bed.receiver.deliverSessionOutput({
        token: hookToken,
        text: `pr_url=${PR_URL}`,
      }),
    ).resolves.toEqual({ accepted: true, refusal: null });
    doneReply();

    await vi.waitFor(() => {
      expect(steps).toHaveBeenCalled();
    });
    const step = steps.mock.calls[0]?.[1].step;
    expect(step?.prompt).toContain(`/review [steps.impl.outputs.pr_url]`);
    expect(step?.prompt).toContain(PR_URL);
    const rows = await stepsOf(runId);
    expect(JSON.parse(rows[0]?.output_json ?? "{}")).toEqual({
      v: 1,
      value: { pr_url: PR_URL },
    });
  });

  it("asks for the variants again when the step that could not start them is rerun, and starts no script of its own for the step", async () => {
    const ready = flows.variantsReady.bind(flows);
    const answers = vi
      .spyOn(flows, "variantsReady")
      .mockImplementationOnce((input) =>
        ready({ ...input, outcome: { kind: "failed", reason: "git failed" } }),
      );
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/forked",
      session: firstSessionOf(TASK_ID),
    });
    const runId = await vi.waitUntil(
      () => answers.mock.calls[0]?.[0].runId ?? null,
    );
    await vi.waitFor(async () => {
      expect((await stepsOf(runId))[0]?.status).toBe("failed");
    });

    await flows.rerunStep({ runId, seq: 0 });

    await vi.waitFor(() => {
      expect(scriptSteps.map(({ props }) => props.seq)).toContain(1);
    });
    expect(scriptSteps.map(({ props }) => props.seq)).toEqual([1]);
    expect(answers).toHaveBeenCalledTimes(2);
  });

  it("refuses an output the step of the session does not declare", async () => {
    await launch("/ship NW-482");

    await expect(
      bed.receiver.deliverSessionOutput({
        token: hookToken,
        text: "branch=main",
      }),
    ).resolves.toEqual({
      accepted: false,
      reason: "undeclared",
      refusal: 'This step declares no output "branch": it declares pr_url.',
    });
  });

  it("holds a step that ends without a required output, then goes on once its value is entered", async () => {
    const runId = await launch("/ship NW-482");

    doneReply();
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({
        status: "waiting",
        missing: ["pr_url"],
      });
    });
    await expect(
      flows.enterOutput({ runId, seq: 0, key: "pr_url", value: PR_URL }),
    ).resolves.toBe(true);

    const rows = await stepsOf(runId);
    expect(rows.map(({ status }) => status)).toEqual(["success", "running"]);
    await expect(runOf()).resolves.toMatchObject({ missing: [] });
  });

  it("refuses a value entered by hand that a session could not post either", async () => {
    const runId = await launch("/ship NW-482");
    doneReply();
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({ missing: ["pr_url"] });
    });

    await expect(
      flows.enterOutput({
        runId,
        seq: 0,
        key: "pr_url",
        value: "x".repeat(64 * 1024 + 1),
      }),
    ).rejects.toThrow("An output value holds 64 KiB at most.");
    await expect(runOf()).resolves.toMatchObject({ missing: ["pr_url"] });
  });

  it("finishes the held step once its session posts the value it missed", async () => {
    const runId = await launch("/ship NW-482");
    doneReply();
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({ missing: ["pr_url"] });
    });

    await bed.receiver.deliverSessionOutput({
      token: hookToken,
      text: `pr_url=${PR_URL}`,
    });

    await vi.waitFor(async () => {
      const rows = await stepsOf(runId);
      expect(rows.map(({ status }) => status)).toEqual(["success", "running"]);
    });
  });

  it("reruns a held skill step in the same step run, its round unchanged, in a new session of the task", async () => {
    const runId = await launch("/ship NW-482");
    doneReply();
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({ missing: ["pr_url"] });
    });
    const steps = vi.spyOn(bed.module.get(SessionService), "startStep");

    await expect(flows.rerunStep({ runId, seq: 0 })).resolves.toEqual({
      kind: "session",
      sessionId: expect.any(String),
    });

    const rows = await stepsOf(runId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("running");
    expect(rows[0]?.session_id).not.toBe(SESSION_ID);
    expect(steps).toHaveBeenCalledWith(SESSION_ID, {
      sessionId: rows[0]?.session_id,
      laneId: null,
      step: expect.objectContaining({ seq: 0, prompt: "/implement NW-482" }),
    });
    await expect(flows.rerunStep({ runId, seq: 0 })).resolves.toBeNull();
  });

  it("holds a script step that ends well without a required output, and reruns its script in the same round", async () => {
    const runId = await launch("/checked add a button");
    doneReply();
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(1);
    });
    expect(scriptSteps[0]?.props.declared).toEqual(["outcome"]);

    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "success",
      outputs: {},
    });
    await expect(flows.runStep({ runId, seq: 1 })).resolves.toMatchObject({
      run: { missing: ["outcome"] },
    });
    await expect(flows.rerunStep({ runId, seq: 1 })).resolves.toEqual({
      kind: "step",
      runId,
      seq: 1,
    });

    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(2);
    });
    expect(scriptSteps[1]?.props).toMatchObject({ seq: 1, round: 0 });
    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "success",
      outputs: {},
    });
    await expect(
      flows.enterOutput({ runId, seq: 1, key: "outcome", value: "green" }),
    ).resolves.toBe(true);
    const rows = await stepsOf(runId);
    expect(rows.map(({ status }) => status)).toEqual([
      "success",
      "success",
      "running",
    ]);
  });

  it("holds a Codex step whose reply ends before it recorded every required output", async () => {
    fakeShellOf(bed.module).runnables.add(FAKE_CODEX);
    const sessions = bed.module.get(SessionService);
    const steps = vi.spyOn(sessions, "startStep");
    const runId = await launch("/codexed the login");
    const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
    bed.skillDisk.put(`${place?.path ?? ""}/.claude/skills`, [
      { folder: "review", text: "" },
    ]);
    doneReply();
    await vi.waitFor(() => {
      expect(steps).toHaveBeenCalledTimes(1);
    });
    const review = steps.mock.calls[0]?.[1].sessionId ?? "";
    const { env } = await startedAs(sessions, review);
    const token = env.VERDIKT_HOOK_TOKEN ?? "";

    await expect(
      bed.receiver.deliverSessionOutput({ token, text: "verdict=approve" }),
    ).resolves.toMatchObject({ accepted: true });
    bed.receiver.deliver({
      token,
      event: "Stop",
      body: { last_assistant_message: DONE_REPLY },
    });

    await vi.waitFor(async () => {
      await expect(runOf(review)).resolves.toMatchObject({
        status: "waiting",
        missing: ["pr_url"],
      });
    });
    expect(steps).toHaveBeenCalledTimes(1);
    const rows = await stepsOf(runId);
    expect(rows.map(({ status }) => status)).toEqual(["success", "waiting"]);
  });
});
