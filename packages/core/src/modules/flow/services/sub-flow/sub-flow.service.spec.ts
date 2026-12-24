import { CommandBus, EventBus, ofType, QueryBus } from "@nestjs/cqrs";
import { RejectStepCommand } from "@repo/core/modules/flow/commands/reject-step/reject-step.command";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { ChildRunDueEvent } from "@repo/core/modules/flow/domain/flow-run/child-run-due.event";
import { ChildRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/child-run-ended.event";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetRunAgainQuery } from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { FlowStepOutputService } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
  putOnBranch,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const IN_APP = {
  kind: "person" as const,
  by: null,
  via: null,
  note: null,
  script: null,
};

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const CHECK = "#!/bin/sh\nexit 0\n";
const TAG = "#!/bin/sh\necho tagged\n";

const SHIP = `steps:
  - run: ./scripts/check.sh
    id: check
  - flow: /final
  - run: ./scripts/check.sh
    id: after
`;

const FINAL = `inputs:
  version: { type: text, required: true }
steps:
  - run: ./scripts/tag.sh
    id: tag
`;

const SHIP_COMPARE = `inputs:
  variants:
    type: list
    default: |
      careful
      terse
steps:
  - flow: /final \${{ item }}
    id: try
    foreach: \${{ inputs.variants }}
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one ships?
  - run: ./scripts/check.sh
    id: after
`;

const REVIEWED = `steps:
  - run: ./scripts/check.sh
    id: check
  - flow: /read
`;

const READ = `steps:
  - skill: review
`;

describe("SubFlowService, through FlowService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let started: FlowScriptStepStartedEvent["props"][];

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    started = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => started.push(event.props));
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "final", text: FINAL },
      { name: "ship-compare", text: SHIP_COMPARE },
      { name: "reviewed", text: REVIEWED },
      { name: "read", text: READ },
    ]);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "review", text: "" },
    ]);
    const scripts = { "scripts/check.sh": CHECK, "scripts/tag.sh": TAG };
    bed.flowDisk.putScripts(FLOW_BED_ROOT, scripts);
    const trust = bed.module.get(TrustService);
    for (const [script, content] of Object.entries(scripts)) {
      await trust.approve({
        root: FLOW_BED_ROOT,
        script,
        content,
        fingerprint: trust.fingerprintOf(content),
      });
    }
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function db(): FlowDb {
    return bed.module.get<symbol, FlowDb>(FLOW_DB);
  }

  async function runsOf() {
    const rows = await db()
      .selectFrom("flow_run")
      .select(["id", "flow_name", "status", "parent_run_id", "parent_seq"])
      .execute();
    return rows.toSorted(
      (one, other) =>
        Number(one.parent_run_id !== null) -
        Number(other.parent_run_id !== null),
    );
  }

  async function scriptStarted(path: string, count = 1) {
    await vi.waitFor(() => {
      expect(started.filter(({ script }) => script.path === path)).toHaveLength(
        count,
      );
    });
    const found = started.filter(({ script }) => script.path === path).at(-1);
    if (found === undefined) {
      throw new Error(`${path} did not start`);
    }
    return found;
  }

  async function launched(prompt = "/ship v2"): Promise<string> {
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    const { runId } = await scriptStarted("scripts/check.sh");
    return runId;
  }

  async function onChild(parentId: string): Promise<string> {
    await flows.scriptStepEnded({
      runId: parentId,
      seq: 0,
      status: "success",
      outputs: {},
    });
    const { runId } = await scriptStarted("scripts/tag.sh");
    return runId;
  }

  async function childFails(parentId: string, childId: string): Promise<void> {
    await db()
      .updateTable("flow_run")
      .set({ status: "failed" })
      .where("id", "=", childId)
      .execute();
    bed.module.get(EventBus).publish(
      new ChildRunEndedEvent({
        runId: childId,
        parent: { runId: parentId, seq: 1 },
      }),
    );
  }

  it("plays the sub-flow frozen at the launch in a child run tied to its step, then goes on with the outputs of its last step", async () => {
    const parentId = await launched();
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "final", text: "steps:\n  - run: ./scripts/check.sh\n" },
    ]);

    const childId = await onChild(parentId);

    expect(started.at(-1)).toMatchObject({
      runId: childId,
      flow: "final",
      argument: "v2",
      inputs: [{ name: "version", value: "v2" }],
      script: { path: "scripts/tag.sh", content: TAG },
    });
    await expect(runsOf()).resolves.toEqual([
      expect.objectContaining({
        id: parentId,
        status: "running",
        parent_run_id: null,
      }),
      expect.objectContaining({
        id: childId,
        flow_name: "final",
        status: "running",
        parent_run_id: parentId,
        parent_seq: 1,
      }),
    ]);

    await flows.scriptStepEnded({
      runId: childId,
      seq: 0,
      status: "success",
      outputs: { tag: "v2-tagged" },
    });

    const after = await scriptStarted("scripts/check.sh", 2);
    expect(after).toMatchObject({
      runId: parentId,
      seq: 2,
      steps: {
        check: { outputs: {} },
        final: { outputs: { tag: "v2-tagged" } },
      },
    });
    await expect(runsOf()).resolves.toEqual([
      expect.objectContaining({ id: parentId, status: "running" }),
      expect.objectContaining({ id: childId, status: "success" }),
    ]);
  });

  it("plays the sub-flow as frozen at the launch, though its file and its script change during the run", async () => {
    const parentId = await launched();
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      {
        name: "final",
        text: "inputs:\n  release: { type: text }\nsteps:\n  - run: ./scripts/tag.sh\n    id: retag\n",
      },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      "scripts/check.sh": CHECK,
      "scripts/tag.sh": "#!/bin/sh\necho changed\n",
    });

    const childId = await onChild(parentId);

    expect(started.at(-1)).toMatchObject({
      runId: childId,
      seq: 0,
      inputs: [{ name: "version", value: "v2" }],
      script: { path: "scripts/tag.sh", content: TAG },
    });
    const child = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(childId);
    expect(child?.snapshot.steps.map(({ id }) => id)).toEqual(["tag"]);
  });

  it("hands the child run a secret input or output of its parent as a secret input, its argument real to run on and masked where it shows", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship-secret",
        text: `inputs:
  token: { type: text, required: true, secret: true }
steps:
  - run: ./scripts/check.sh
    id: check
    outputs:
      key: { type: text, secret: true }
  - flow: /final \${{ inputs.token }}-\${{ steps.check.outputs.key }}
`,
      },
      { name: "final", text: FINAL },
    ]);
    await createFlowTask(bed, {
      inputs: { token: "s3cret" },
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/ship-secret",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    const { runId: parentId } = await scriptStarted("scripts/check.sh");

    await flows.scriptStepEnded({
      runId: parentId,
      seq: 0,
      status: "success",
      outputs: { key: "k3y" },
    });

    const child = await scriptStarted("scripts/tag.sh");
    expect(child).toMatchObject({
      argument: "s3cret-k3y",
      inputs: [{ name: "version", value: "s3cret-k3y", secret: true }],
    });
    const stored = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(child.runId);
    expect(stored?.snapshot).toMatchObject({
      argument: "s3cret-k3y",
      argumentSecret: true,
    });
  });

  it("hands the child run its parent's secret argument as secret, when its flow: step has no text", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship-plain",
        text: `inputs:
  token: { type: text, required: true, secret: true }
steps:
  - flow: /final
`,
      },
      { name: "final", text: FINAL },
    ]);
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/ship-plain s3cret",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });

    const child = await scriptStarted("scripts/tag.sh");
    expect(child).toMatchObject({
      argument: "s3cret",
      inputs: [{ name: "version", value: "s3cret", secret: true }],
    });
    const stored = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(child.runId);
    expect(stored?.snapshot.argumentSecret).toBe(true);
  });

  it("masks the child run's argument when it fills a first input its sub-flow declares secret, though the parent's value was not secret", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship-deploy",
        text: `steps:
  - run: ./scripts/check.sh
    id: check
    outputs:
      raw: { type: text }
  - flow: /deploy \${{ steps.check.outputs.raw }}
`,
      },
      {
        name: "deploy",
        text: `inputs:
  token: { type: text, required: true, secret: true }
steps:
  - run: ./scripts/tag.sh
    id: tag
`,
      },
    ]);
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/ship-deploy",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    const { runId: parentId } = await scriptStarted("scripts/check.sh");

    await flows.scriptStepEnded({
      runId: parentId,
      seq: 0,
      status: "success",
      outputs: { raw: "t0k3n" },
    });

    const child = await scriptStarted("scripts/tag.sh");
    expect(child).toMatchObject({
      argument: "t0k3n",
      inputs: [{ name: "token", value: "t0k3n", secret: true }],
    });
    const stored = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(child.runId);
    expect(stored?.snapshot.argumentSecret).toBe(true);
  });

  it("keeps an output its sub-flow declares secret secret as an output of the flow: step", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship-twice",
        text: `steps:
  - flow: /keyed v1
    id: first
  - flow: /final \${{ steps.first.outputs.key }}
`,
      },
      {
        name: "keyed",
        text: `inputs:
  version: { type: text, required: true }
steps:
  - run: ./scripts/tag.sh
    id: tag
    outputs:
      key: { type: text, secret: true }
`,
      },
      { name: "final", text: FINAL },
    ]);
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/ship-twice",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    const first = await scriptStarted("scripts/tag.sh");

    await flows.scriptStepEnded({
      runId: first.runId,
      seq: 0,
      status: "success",
      outputs: { key: "k3y" },
    });

    expect(await scriptStarted("scripts/tag.sh", 2)).toMatchObject({
      argument: "k3y",
      inputs: [{ name: "version", value: "k3y", secret: true }],
    });
  });

  it("starts no second child run when its step is due again, or caught up, while its child runs", async () => {
    const parentId = await launched();
    const childId = await onChild(parentId);

    bed.module
      .get(EventBus)
      .publish(new ChildRunDueEvent({ runId: parentId, seq: 1, item: null }));
    await bed.module.get(FlowRunRecoveryService).recovered(parentId);

    await vi.waitFor(async () => {
      await expect(runsOf()).resolves.toEqual([
        expect.objectContaining({ id: parentId, parent_run_id: null }),
        expect.objectContaining({ id: childId, parent_run_id: parentId }),
      ]);
    });
    expect(
      started.filter(({ script }) => script.path === "scripts/tag.sh"),
    ).toHaveLength(1);
  });

  it("starts a new child run when its flow: step, failed by its child, runs again, and shows that one on the step", async () => {
    const parentId = await launched();
    const failedId = await onChild(parentId);
    await childFails(parentId, failedId);
    await vi.waitFor(async () => {
      await expect(runsOf()).resolves.toContainEqual(
        expect.objectContaining({ id: parentId, status: "waiting" }),
      );
    });
    const parent = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(parentId);
    expect(parent?.stepAt(1)?.failure).toBe('The sub-flow "final" failed.');

    bed.clock.advance(1000);
    await flows.rerunStep({ runId: parentId, seq: 1 });

    const { runId: againId } = await scriptStarted("scripts/tag.sh", 2);
    expect(againId).not.toBe(failedId);
    const [run] = await flows.taskRuns([TASK_ID]);
    expect(run?.steps.find(({ seq }) => seq === 1)?.sub).toMatchObject({
      runId: againId,
      status: "running",
    });
  });

  it("goes on with the outputs its last step collected from its items, when the sub-flow ends on a foreach: step", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      {
        name: "final",
        text: `inputs:
  version: { type: text, required: true }
  hosts:
    type: list
    default: |
      alpha
      beta
steps:
  - run: ./scripts/tag.sh
    id: tag
    foreach: \${{ inputs.hosts }}
`,
      },
    ]);
    const parentId = await launched();
    const firstId = await onChild(parentId);
    await flows.scriptStepEnded({
      runId: firstId,
      seq: 1,
      status: "success",
      outputs: { tag: "alpha-tag" },
    });
    const second = await scriptStarted("scripts/tag.sh", 2);
    await flows.scriptStepEnded({
      runId: second.runId,
      seq: second.seq,
      status: "success",
      outputs: { tag: "beta-tag" },
    });

    await expect(scriptStarted("scripts/check.sh", 2)).resolves.toMatchObject({
      runId: parentId,
      steps: { final: { outputs: { tag: '["alpha-tag","beta-tag"]' } } },
    });
  });

  it("refuses to run a child run again on its own: its parent's flow: step runs it again", async () => {
    const parentId = await launched();
    const childId = await onChild(parentId);
    await flows.scriptStepEnded({
      runId: childId,
      seq: 0,
      status: "success",
      outputs: { tag: "v2-tagged" },
    });
    await scriptStarted("scripts/check.sh", 2);

    await expect(
      bed.module
        .get(QueryBus)
        .execute(new GetRunAgainQuery({ runId: childId, from: "base" })),
    ).rejects.toThrow("a child run runs again through its parent's flow: step");
    await expect(
      bed.module
        .get(CommandBus)
        .execute(
          new RunFlowAgainCommand({ runId: childId, from: "base", ab: null }),
        ),
    ).rejects.toThrow("a child run runs again through its parent's flow: step");
  });

  it("fails the flow: step and says why when its child run cannot start", async () => {
    const runs = bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    vi.spyOn(runs, "childrenOf").mockRejectedValue(
      new Error("the database is locked"),
    );
    const runId = await launched();

    await flows.scriptStepEnded({
      runId,
      seq: 0,
      status: "success",
      outputs: {},
    });

    await vi.waitFor(async () => {
      const run = await runs.getById(runId);
      expect(run?.status).toBe("waiting");
      expect(run?.stepAt(1)).toMatchObject({
        status: "failed",
        failure: "The sub-flow of this step could not start.",
      });
    });
  });

  it("cancels a child run that could not start with no session it never had, and Retry starts another", async () => {
    const runs = bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    const sessions = bed.module.get(SessionService);
    const parentId = await launched("/reviewed");
    const save = runs.save.bind(runs);
    vi.spyOn(sessions, "create").mockImplementationOnce(() => {
      vi.spyOn(runs, "save").mockImplementationOnce(() => {
        vi.mocked(runs.save).mockImplementation(save);
        return Promise.reject(new Error("the disk is full"));
      });
      return Promise.reject(new Error("the worktree cannot be read"));
    });

    await flows.scriptStepEnded({
      runId: parentId,
      seq: 0,
      status: "success",
      outputs: {},
    });

    const child = await vi.waitFor(async () => {
      const [one] = await runs.childrenOf([parentId]);
      expect(one?.status).toBe("canceled");
      return one;
    });
    expect(child?.stepAt(0)).toMatchObject({
      status: "canceled",
      sessionId: null,
    });
    expect((await runs.getById(parentId))?.stepAt(1)).toMatchObject({
      status: "failed",
      failure: "The sub-flow of this step could not start.",
    });
    bed.clock.advance(1000);
    await flows.rerunStep({ runId: parentId, seq: 1 });
    await vi.waitFor(async () => {
      const again = (await runs.childrenOf([parentId])).find(
        ({ id }) => id !== child?.id,
      );
      expect(again?.status).toBe("running");
      const sessionId = again?.stepAt(0)?.sessionId ?? "";
      expect(await sessions.titleOf(sessionId)).not.toBeNull();
    });
  });

  it("stops the child run of a parent that stops", async () => {
    const parentId = await launched();
    const childId = await onChild(parentId);

    await bed.module.get(FlowRunControlService).stop(parentId);

    await vi.waitFor(async () => {
      await expect(runsOf()).resolves.toEqual([
        expect.objectContaining({ id: parentId, status: "canceled" }),
        expect.objectContaining({ id: childId, status: "canceled" }),
      ]);
    });
  });

  it("stops the child run its flow: step still has when that step fails, so Retry starts the only one", async () => {
    const parentId = await launched();
    const childId = await onChild(parentId);

    await bed.module.get(FlowStepFailureService).failed({
      runId: parentId,
      seq: 1,
      reason: "The budget of this step could not be watched.",
      err: null,
    });

    await vi.waitFor(async () => {
      await expect(runsOf()).resolves.toEqual([
        expect.objectContaining({ id: parentId, status: "waiting" }),
        expect.objectContaining({ id: childId, status: "canceled" }),
      ]);
    });
    bed.clock.advance(1000);
    await flows.rerunStep({ runId: parentId, seq: 1 });
    const again = await scriptStarted("scripts/tag.sh", 2);
    expect(again.runId).not.toBe(childId);
    const runs = await runsOf();
    expect(runs.map(({ status }) => status).toSorted()).toEqual([
      "canceled",
      "running",
      "running",
    ]);
  });

  it("stops the parent of a child run that stops, without a word to the user", async () => {
    const told: object[] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowRunEndedEvent, FlowStepFailedEvent))
      .subscribe((event) => told.push(event));
    const parentId = await launched();
    const childId = await onChild(parentId);

    await bed.module.get(FlowRunControlService).stop(childId);

    await vi.waitFor(async () => {
      await expect(runsOf()).resolves.toEqual([
        expect.objectContaining({ id: parentId, status: "canceled" }),
        expect.objectContaining({ id: childId, status: "canceled" }),
      ]);
    });
    const parent = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(parentId);
    expect(parent?.stepAt(1)).toMatchObject({
      status: "canceled",
      failure: null,
    });
    expect(told).toEqual([]);
  });

  it("cancels the parent of a child run whose approval is refused, without a word to the user", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "final", text: `${FINAL}    confirm: true\n` },
    ]);
    const told: object[] = [];
    const asked: FlowStepSuspendedEvent["props"][] = [];
    const events = bed.module.get(EventBus);
    events
      .pipe(ofType(FlowRunEndedEvent, FlowStepFailedEvent))
      .subscribe((event) => told.push(event));
    events
      .pipe(ofType(FlowStepSuspendedEvent))
      .subscribe((event) => asked.push(event.props));
    const parentId = await launched();
    await flows.scriptStepEnded({
      runId: parentId,
      seq: 0,
      status: "success",
      outputs: {},
    });
    await vi.waitFor(() => {
      expect(asked).toHaveLength(1);
    });
    const childId = asked[0]?.runId ?? "";
    expect(childId).not.toBe(parentId);

    await expect(
      bed.module
        .get(CommandBus)
        .execute(new RejectStepCommand({ runId: childId, seq: 0 })),
    ).resolves.toBe(true);

    await vi.waitFor(async () => {
      await expect(runsOf()).resolves.toEqual([
        expect.objectContaining({ id: parentId, status: "canceled" }),
        expect.objectContaining({ id: childId, status: "canceled" }),
      ]);
    });
    expect(told).toEqual([]);
  });

  it("stops on restart the child run of a parent that was stopped just before the app quit", async () => {
    const parentId = await launched();
    const childId = await onChild(parentId);
    await db()
      .updateTable("flow_run")
      .set({ status: "canceled" })
      .where("id", "=", parentId)
      .execute();

    await bed.module.get(FlowRunRecoveryService).recovered(childId);

    await expect(runsOf()).resolves.toContainEqual(
      expect.objectContaining({ id: childId, status: "canceled" }),
    );
  });

  it("leaves the parent waiting on a stopped child run that was restarted before the parent heard of its end", async () => {
    const parentId = await launched();
    const childId = await onChild(parentId);

    bed.module.get(EventBus).publish(
      new ChildRunEndedEvent({
        runId: childId,
        parent: { runId: parentId, seq: 1 },
      }),
    );
    await bed.module
      .get(FlowRunQueueService)
      .queued(parentId, () => Promise.resolve());

    await expect(runsOf()).resolves.toEqual([
      expect.objectContaining({ id: parentId, status: "running" }),
      expect.objectContaining({ id: childId, status: "running" }),
    ]);
  });

  it("stops on restart a parent whose child run was stopped just before the app quit", async () => {
    const parentId = await launched();
    const childId = await onChild(parentId);
    await db()
      .updateTable("flow_run")
      .set({ status: "canceled" })
      .where("id", "=", childId)
      .execute();

    await bed.module.get(FlowRunRecoveryService).recovered(parentId);

    await expect(runsOf()).resolves.toContainEqual(
      expect.objectContaining({ id: parentId, status: "canceled" }),
    );
  });

  it("starts a new child run on restart when its flow: step ran again but the app quit before its child started", async () => {
    const parentId = await launched();
    const failedId = await onChild(parentId);
    await childFails(parentId, failedId);
    await vi.waitFor(async () => {
      await expect(runsOf()).resolves.toContainEqual(
        expect.objectContaining({ id: parentId, status: "waiting" }),
      );
    });
    bed.clock.advance(1000);
    await flows.rerunStep({ runId: parentId, seq: 1 });
    const { runId: lost } = await scriptStarted("scripts/tag.sh", 2);
    await db().deleteFrom("flow_run").where("id", "=", lost).execute();

    await bed.module.get(FlowRunRecoveryService).recovered(parentId);

    const { runId: third } = await scriptStarted("scripts/tag.sh", 3);
    expect([failedId, lost]).not.toContain(third);
    await expect(runsOf()).resolves.toContainEqual(
      expect.objectContaining({ id: parentId, status: "running" }),
    );
  });

  it("catches up on restart: a parent waiting on a finished child goes on, and one whose child is gone starts it again", async () => {
    const parentId = await launched();
    const childId = await onChild(parentId);
    const recovery = bed.module.get(FlowRunRecoveryService);
    await db()
      .updateTable("flow_run")
      .set({ status: "success" })
      .where("id", "=", childId)
      .execute();

    await recovery.recovered(parentId);

    await expect(scriptStarted("scripts/check.sh", 2)).resolves.toMatchObject({
      runId: parentId,
      seq: 2,
    });

    await flows.scriptStepEnded({
      runId: parentId,
      seq: 2,
      status: "failed",
      outputs: {},
    });
    await bed.module.get(FlowRunControlService).restart({
      runId: parentId,
      index: 1,
      args: null,
    });
    const { runId: again } = await scriptStarted("scripts/tag.sh", 2);
    await db().deleteFrom("flow_run").where("id", "=", again).execute();

    await recovery.recovered(parentId);

    const { runId: third } = await scriptStarted("scripts/tag.sh", 3);
    expect(third).not.toBe(again);
    await expect(runsOf()).resolves.toContainEqual(
      expect.objectContaining({ id: third, parent_run_id: parentId }),
    );
  });

  it("fails the flow: step, and leaves the parent waiting, when the sub-flow's required input has no value", async () => {
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/ship",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    const { runId: parentId } = await scriptStarted("scripts/check.sh");

    await flows.scriptStepEnded({
      runId: parentId,
      seq: 0,
      status: "success",
      outputs: {},
    });

    await vi.waitFor(async () => {
      await expect(runsOf()).resolves.toEqual([
        expect.objectContaining({ id: parentId, status: "waiting" }),
      ]);
    });
    expect(started.map(({ script }) => script.path)).toEqual([
      "scripts/check.sh",
    ]);
    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(parentId);
    expect(run?.stepAt(1)?.failure).toContain("version");
  });

  async function compared(): Promise<string> {
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/ship-compare",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    const first = await scriptStarted("scripts/tag.sh");
    await flows.scriptStepEnded({
      runId: first.runId,
      seq: 0,
      status: "success",
      outputs: { tag: "careful-tag" },
    });
    const second = await scriptStarted("scripts/tag.sh", 2);
    await flows.scriptStepEnded({
      runId: second.runId,
      seq: 0,
      status: "success",
      outputs: { tag: "terse-tag" },
    });
    const parent = await runsOf();
    const parentId = parent[0]?.id ?? "";
    await vi.waitFor(async () => {
      const run = await bed.module
        .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
        .getById(parentId);
      expect(run?.status).toBe("suspended");
    });
    return parentId;
  }

  describe("with a flow: step whose items are the variants of an A/B", () => {
    it("plays one child run per item, one after the other, then offers each as a flow variant of the choose: step", async () => {
      const parentId = await compared();

      expect(
        started
          .filter(({ script }) => script.path === "scripts/tag.sh")
          .map(({ inputs }) => inputs),
      ).toEqual([
        [expect.objectContaining({ name: "version", value: "careful" })],
        [expect.objectContaining({ name: "version", value: "terse" })],
      ]);
      await expect(runsOf()).resolves.toEqual([
        expect.objectContaining({ id: parentId, parent_run_id: null }),
        expect.objectContaining({ parent_run_id: parentId, parent_seq: 1 }),
        expect.objectContaining({ parent_run_id: parentId, parent_seq: 2 }),
      ]);
      const run = await flows.runStep({ runId: parentId, seq: 3 });
      expect(run?.run.suspension).toMatchObject({
        kind: "choice",
        question: "Which one ships?",
        variants: [
          {
            label: "careful",
            kind: "flow",
            agent: null,
            flow: "final",
            stepCount: 1,
          },
          {
            label: "terse",
            kind: "flow",
            agent: null,
            flow: "final",
            stepCount: 1,
          },
        ],
      });

      await expect(
        bed.module.get(FlowStepAnswerService).answered({
          runId: parentId,
          seq: 3,
          answer: "terse",
          fields: {},
          answerer: IN_APP,
        }),
      ).resolves.toBe(true);

      await expect(scriptStarted("scripts/check.sh")).resolves.toMatchObject({
        runId: parentId,
        steps: { pick: { outputs: { tag: "terse-tag" } } },
      });
    });

    it("rules out the variant whose sub-flow has a failed step, and plays the next one", async () => {
      await createFlowTask(bed, {
        inputs: null,
        from: "base",
        orgId: null,
        id: TASK_ID,
        prompt: "/ship-compare",
        session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
      });
      const first = await scriptStarted("scripts/tag.sh");
      await flows.scriptStepEnded({
        runId: first.runId,
        seq: 0,
        status: "failed",
        outputs: {},
      });

      const second = await scriptStarted("scripts/tag.sh", 2);
      await flows.scriptStepEnded({
        runId: second.runId,
        seq: 0,
        status: "success",
        outputs: { tag: "terse-tag" },
      });

      const parentId = (await runsOf())[0]?.id ?? "";
      await vi.waitFor(async () => {
        const run = await flows.runStep({ runId: parentId, seq: 3 });
        expect(run?.run.suspension).toMatchObject({
          kind: "choice",
          variants: [
            { label: "careful", ruledOut: "failed" },
            { label: "terse", ruledOut: null },
          ],
        });
      });
      await expect(runsOf()).resolves.toContainEqual(
        expect.objectContaining({ id: first.runId, status: "failed" }),
      );
    });

    it("rules no variant out when the task turns off, and plays the interrupted one again on a Retry", async () => {
      await createFlowTask(bed, {
        inputs: null,
        from: "base",
        orgId: null,
        id: TASK_ID,
        prompt: "/ship-compare",
        session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
      });
      const first = await scriptStarted("scripts/tag.sh");
      await bed.module.get(TaskService).turnOff(TASK_ID);

      await flows.scriptStepEnded({
        runId: first.runId,
        seq: 0,
        status: "error",
        outputs: {},
        stopped: true,
      });

      const interrupted = await flows.runStep({ runId: first.runId, seq: 0 });
      expect(interrupted?.run.status).toBe("interrupted");
      await bed.module
        .get(FlowStepOutputService)
        .rerun({ runId: first.runId, seq: 0 });
      const again = await scriptStarted("scripts/tag.sh", 2);
      expect(again.runId).toBe(first.runId);
    });

    it("runs another A/B with the variants checked again only, keeping the others", async () => {
      const parentId = await compared();
      await bed.module.get(FlowStepAnswerService).answered({
        runId: parentId,
        seq: 3,
        answer: "terse",
        fields: {},
        answerer: IN_APP,
      });
      const after = await scriptStarted("scripts/check.sh");
      await flows.scriptStepEnded({
        runId: parentId,
        seq: after.seq,
        status: "success",
        outputs: {},
      });
      await vi.waitFor(async () => {
        await expect(runsOf()).resolves.toContainEqual(
          expect.objectContaining({ id: parentId, status: "success" }),
        );
      });

      await putOnBranch(bed, {
        taskId: TASK_ID,
        scripts: {
          "scripts/check.sh": CHECK,
          "scripts/tag.sh": TAG,
        },
      });
      const view = await bed.module
        .get(QueryBus)
        .execute(new GetRunAgainQuery({ runId: parentId, from: "base" }));
      expect(view.ab).toMatchObject({
        stepId: "try",
        starts: ["try"],
        variants: [
          { value: "careful", ran: true },
          { value: "terse", ran: true },
        ],
      });
      await bed.module.get(CommandBus).execute(
        new RunFlowAgainCommand({
          runId: parentId,
          from: "base",
          ab: {
            from: "try",
            goal: "",
            variants: [
              { value: "careful", checked: false },
              { value: "terse", checked: true },
            ],
          },
        }),
      );

      const again = await scriptStarted("scripts/tag.sh", 3);
      expect(again.inputs).toEqual([
        expect.objectContaining({ name: "version", value: "terse" }),
      ]);
      const children = (await runsOf()).filter(
        ({ parent_run_id: parent }) => parent !== null && parent !== parentId,
      );
      expect(children).toEqual([
        expect.objectContaining({ id: again.runId, parent_seq: 2 }),
      ]);
    });
  });
});
