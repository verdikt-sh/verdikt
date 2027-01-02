import { CommandBus, EventBus, ofType, QueryBus } from "@nestjs/cqrs";
import { AnswerStepCommand } from "@repo/core/modules/flow/commands/answer-step/answer-step.command";
import { ApproveStepCommand } from "@repo/core/modules/flow/commands/approve-step/approve-step.command";
import { EnterStepOutputCommand } from "@repo/core/modules/flow/commands/enter-step-output/enter-step-output.command";
import { OneMoreRoundCommand } from "@repo/core/modules/flow/commands/one-more-round/one-more-round.command";
import { PauseRunCommand } from "@repo/core/modules/flow/commands/pause-run/pause-run.command";
import { RejectStepCommand } from "@repo/core/modules/flow/commands/reject-step/reject-step.command";
import { RerunStepCommand } from "@repo/core/modules/flow/commands/rerun-step/rerun-step.command";
import { RestartRunCommand } from "@repo/core/modules/flow/commands/restart-run/restart-run.command";
import { ResumeRunCommand } from "@repo/core/modules/flow/commands/resume-run/resume-run.command";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import { SkipStepCommand } from "@repo/core/modules/flow/commands/skip-step/skip-step.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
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
import { FlowChildRunOverException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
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
import { runsRereadAsTold } from "@repo/core/test-utils/flow-run-reread";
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
      startRef: null,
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
      startRef: null,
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
      startRef: null,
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
      startRef: null,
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
      startRef: null,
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
    await expect(flows.childRunsOf(TASK_ID)).resolves.toEqual(
      new Map([
        [failedId, { runId: parentId, seq: 1, attempt: 0 }],
        [againId, { runId: parentId, seq: 1, attempt: 1 }],
      ]),
    );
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

  it("asks for the lanes of a sub-flow that starts on variants, and never runs its first step outside one", async () => {
    const asked: FlowVariantsStartingEvent["props"][] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowVariantsStartingEvent))
      .subscribe((event) => asked.push(event.props));
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      {
        name: "final",
        text: `version: 2
inputs:
  version: { type: text, required: true }
steps:
  - run: ./scripts/tag.sh
    id: tags
    workspace: own
    foreach: |
      alpha
      beta
  - choose: \${{ steps.tags.outputs }}
    id: pick
    ask: Which one ships?
    merge: winner
`,
      },
    ]);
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
    expect(asked[0]).toMatchObject({ seq: 0, places: [{}, {}] });
    expect(asked[0]?.runId).not.toBe(parentId);
    await vi.waitFor(() => {
      expect(started.map(({ seq }) => seq)).toContain(2);
    });
    expect(
      started
        .filter(({ script }) => script.path === "scripts/tag.sh")
        .map(({ seq, variant }) => ({ seq, inVariant: variant !== null })),
    ).toEqual([
      { seq: 1, inVariant: true },
      { seq: 2, inVariant: true },
    ]);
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
        .get(QueryBus)
        .execute(new GetRunAgainQuery({ runId: childId, from: "base" })),
    ).rejects.toThrow(FlowChildRunOverException);
    await expect(
      bed.module.get(CommandBus).execute(
        new RunFlowAgainCommand({
          withoutTools: [],
          askToolsOf: [],
          runId: childId,
          from: "base",
          ab: null,
        }),
      ),
    ).rejects.toThrow("a child run runs again through its parent's flow: step");
  });

  const CHILD_ENDS: Readonly<
    Record<string, (parentId: string, childId: string) => Promise<unknown>>
  > = {
    success: (_parentId, childId) =>
      flows.scriptStepEnded({
        runId: childId,
        seq: 0,
        status: "success",
        outputs: {},
      }),
    canceled: (_parentId, childId) =>
      bed.module.get(FlowRunControlService).stop(childId),
    failed: childFails,
  };

  const PARENT_MOVED: Readonly<Record<string, string>> = {
    success: "running",
    canceled: "canceled",
    failed: "waiting",
  };

  async function childOver(
    status: string,
  ): Promise<{ parentId: string; childId: string }> {
    const parentId = await launched();
    const childId = await onChild(parentId);
    await CHILD_ENDS[status]?.(parentId, childId);
    await vi.waitFor(async () => {
      await expect(runsOf()).resolves.toEqual([
        expect.objectContaining({ id: parentId, status: PARENT_MOVED[status] }),
        expect.objectContaining({ id: childId, status }),
      ]);
    });
    if (status === "success") await scriptStarted("scripts/check.sh", 2);
    return { parentId, childId };
  }

  it.each(["success", "canceled", "failed"])(
    "refuses to restart on its own a child run that is over, %s, and plays nothing",
    async (status) => {
      const { childId } = await childOver(status);
      const runs = await runsOf();
      const played = started.length;

      await expect(
        bed.module
          .get(CommandBus)
          .execute(
            new RestartRunCommand({ runId: childId, index: 0, args: null }),
          ),
      ).rejects.toThrow(FlowChildRunOverException);

      await expect(runsOf()).resolves.toEqual(runs);
      expect(started).toHaveLength(played);
    },
  );

  it.each(["success", "canceled", "failed"])(
    "plays nothing of a child run that is over, %s, on any other command",
    async (status) => {
      const { childId } = await childOver(status);
      const runs = await runsOf();
      const played = started.length;
      const commands = bed.module.get(CommandBus);
      const at = { runId: childId, seq: 0 };

      await expect(
        Promise.all([
          commands.execute(new RerunStepCommand(at)),
          commands.execute(new ResumeRunCommand({ runId: childId })),
          commands.execute(new OneMoreRoundCommand(at)),
          commands.execute(new SkipStepCommand({ ...at, to: null })),
          commands.execute(new ApproveStepCommand(at)),
        ]),
      ).resolves.toEqual([null, null, null, null, null]);
      await expect(
        Promise.all([
          commands.execute(new PauseRunCommand({ runId: childId })),
          commands.execute(new StopRunCommand({ runId: childId })),
          commands.execute(new RejectStepCommand(at)),
          commands.execute(
            new AnswerStepCommand({ ...at, answer: "go", fields: {} }),
          ),
          commands.execute(
            new EnterStepOutputCommand({ ...at, key: "tag", value: "v2" }),
          ),
        ]),
      ).resolves.toEqual([false, false, false, false, false]);

      await expect(runsOf()).resolves.toEqual(runs);
      expect(started).toHaveLength(played);
    },
  );

  it("restarts a child run still under way that waits on its failed step", async () => {
    const parentId = await launched();
    const childId = await onChild(parentId);
    await flows.scriptStepEnded({
      runId: childId,
      seq: 0,
      status: "failed",
      outputs: {},
    });

    await expect(
      bed.module
        .get(CommandBus)
        .execute(
          new RestartRunCommand({ runId: childId, index: 0, args: null }),
        ),
    ).resolves.toEqual({ kind: "step", runId: childId, seq: 1 });

    await expect(scriptStarted("scripts/tag.sh", 2)).resolves.toMatchObject({
      runId: childId,
      seq: 1,
    });
  });

  it.each(["success", "canceled", "failed"])(
    "plays the sub-flow again in a new child run when its parent restarts from the flow: step, its child over as %s",
    async (status) => {
      const { parentId, childId } = await childOver(status);
      if (status === "success") {
        await flows.scriptStepEnded({
          runId: parentId,
          seq: 2,
          status: "success",
          outputs: {},
        });
      }
      bed.clock.advance(1000);

      await bed.module
        .get(CommandBus)
        .execute(
          new RestartRunCommand({ runId: parentId, index: 1, args: null }),
        );

      const { runId: againId } = await scriptStarted("scripts/tag.sh", 2);
      expect(againId).not.toBe(childId);
      await expect(runsOf()).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: parentId, status: "running" }),
          expect.objectContaining({ id: childId, status }),
          expect.objectContaining({ id: againId, parent_run_id: parentId }),
        ]),
      );
    },
  );

  it("plays the sub-flow of a later pass again through its parent only, each pass keeping its own child run", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship",
        text: `version: 2
steps:
  - run: ./scripts/check.sh
    id: check
  - flow: /final
    id: final
  - ask: Once more?
    id: again
    next: { more: final, done: end }
    max: 3
`,
      },
      { name: "final", text: FINAL },
    ]);
    const parentId = await launched();
    const passes = [await onChild(parentId)];
    const answers = bed.module.get(FlowStepAnswerService);
    const runs = bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    const asks = async (childId: string, seq: number): Promise<void> => {
      await flows.scriptStepEnded({
        runId: childId,
        seq: 0,
        status: "success",
        outputs: {},
      });
      await vi.waitFor(async () => {
        const run = await runs.getById(parentId);
        expect(run?.status).toBe("suspended");
        expect(run?.currentStep()?.seq).toBe(seq);
      });
    };
    await asks(passes[0] ?? "", 2);
    await answers.answered({
      runId: parentId,
      seq: 2,
      answer: "more",
      fields: {},
      answerer: IN_APP,
    });
    passes.push((await scriptStarted("scripts/tag.sh", 2)).runId);
    await asks(passes[1] ?? "", 4);
    const commands = bed.module.get(CommandBus);

    for (const runId of passes) {
      await expect(
        commands.execute(
          new RestartRunCommand({ runId, index: 0, args: null }),
        ),
      ).rejects.toThrow(FlowChildRunOverException);
    }
    await commands.execute(
      new RestartRunCommand({ runId: parentId, index: 1, args: null }),
    );

    passes.push((await scriptStarted("scripts/tag.sh", 3)).runId);
    const children = (await runs.childrenOf([parentId])).toSorted(
      (one, other) => (one.parent()?.seq ?? 0) - (other.parent()?.seq ?? 0),
    );
    expect(
      children.map((run) => [run.id, run.parent()?.seq, run.status]),
    ).toEqual([
      [passes[0], 1, "success"],
      [passes[1], 3, "success"],
      [passes[2], 5, "running"],
    ]);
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

  it("leaves the parent waiting when it hears of the end of a child run still under way", async () => {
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

  it("holds the parent before its next step when its child run is paused on its last step, until it is resumed", async () => {
    const parentId = await launched();
    const childId = await onChild(parentId);
    const control = bed.module.get(FlowRunControlService);
    await expect(control.pause(childId)).resolves.toBe(true);

    await flows.scriptStepEnded({
      runId: childId,
      seq: 0,
      status: "success",
      outputs: {},
    });

    await vi.waitFor(async () => {
      await expect(runsOf()).resolves.toMatchObject([
        { id: parentId, status: "waiting" },
        { id: childId, status: "success" },
      ]);
    });
    expect(
      started.filter(({ script }) => script.path === "scripts/check.sh"),
    ).toHaveLength(1);
    await expect(control.resume(childId)).resolves.toBeNull();

    await control.resume(parentId);

    await expect(scriptStarted("scripts/check.sh", 2)).resolves.toMatchObject({
      runId: parentId,
      seq: 2,
    });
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
      startRef: null,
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

  it("tells a window that rereads only the task a change names of each move of a sub-flow and of its parent", async () => {
    const parentId = await launched();
    const shown = await runsRereadAsTold(bed, [TASK_ID]);
    const childId = await onChild(parentId);
    await shown.settlesOn(([run]) => {
      expect(run?.steps[1]).toMatchObject({
        status: "running",
        sub: { status: "running" },
      });
    });

    await flows.scriptStepEnded({
      runId: childId,
      seq: 0,
      status: "failed",
      outputs: {},
    });
    await shown.settlesOn(([run]) => {
      expect(run?.steps[1]?.sub).toMatchObject({ status: "waiting" });
    });

    await flows.rerunStep({ runId: childId, seq: 0 });
    await scriptStarted("scripts/tag.sh", 2);
    await shown.settlesOn(([run]) => {
      expect(run?.steps[1]?.sub).toMatchObject({ status: "running" });
    });

    await flows.scriptStepEnded({
      runId: childId,
      seq: 0,
      status: "success",
      outputs: { tag: "v2-tagged" },
    });
    await scriptStarted("scripts/check.sh", 2);
    await shown.settlesOn(([run]) => {
      expect(run?.steps.map(({ status }) => status)).toEqual([
        "success",
        "success",
        "running",
      ]);
      expect(run?.steps[1]?.sub).toMatchObject({ status: "success" });
    });

    await bed.module.get(FlowRunControlService).stop(parentId);
    await shown.settlesOn(([run]) => {
      expect(run?.status).toBe("canceled");
    });
    await shown.stop();
  });

  it("tells it that a stopped sub-flow stopped its parent", async () => {
    const parentId = await launched();
    const shown = await runsRereadAsTold(bed, [TASK_ID]);
    const childId = await onChild(parentId);

    await bed.module.get(FlowRunControlService).stop(childId);

    await shown.settlesOn(([run]) => {
      expect(run).toMatchObject({ runId: parentId, status: "canceled" });
      expect(run?.steps[1]?.sub).toMatchObject({ status: "canceled" });
    });
    await shown.stop();
  });

  async function compared(): Promise<string> {
    await createFlowTask(bed, {
      startRef: null,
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
        startRef: null,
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
        startRef: null,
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

    it("plays the sub-flow of every item again through its parent only", async () => {
      const parentId = await compared();
      const over = (await runsOf()).filter(({ id }) => id !== parentId);
      const commands = bed.module.get(CommandBus);

      for (const { id: runId } of over) {
        await expect(
          commands.execute(
            new RestartRunCommand({ runId, index: 0, args: null }),
          ),
        ).rejects.toThrow(FlowChildRunOverException);
      }
      await commands.execute(
        new RestartRunCommand({ runId: parentId, index: 0, args: null }),
      );

      const careful = await scriptStarted("scripts/tag.sh", 3);
      await flows.scriptStepEnded({
        runId: careful.runId,
        seq: 0,
        status: "success",
        outputs: { tag: "careful-again" },
      });
      const terse = await scriptStarted("scripts/tag.sh", 4);
      expect([careful, terse].map(({ inputs }) => inputs[0]?.value)).toEqual([
        "careful",
        "terse",
      ]);
      expect(over.map(({ id }) => id)).not.toContain(careful.runId);
      expect(over.map(({ id }) => id)).not.toContain(terse.runId);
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
          withoutTools: [],
          askToolsOf: [],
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
