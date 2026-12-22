import { CommandBus, EventBus, ofType, QueryBus } from "@nestjs/cqrs";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import type { SnapshotStep } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetRunAgainQuery } from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import { FlowRunAgainService } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.service";
import type { AgentName } from "@repo/core/modules/session/session.service";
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
const CHECK = "#!/bin/sh\nexit 0\n";
const SHIP = "#!/bin/sh\necho ship\n";
const SHIP_FIXED = "#!/bin/sh\necho ship --fixed\n";

function skillStep(
  id: string,
  { agent, model }: { agent: AgentName | null; model: string },
): SnapshotStep {
  return {
    kind: "skill",
    id,
    skill: "implement",
    args: null,
    transition: "goes-on",
    model,
    effort: "low",
    session: "new",
    foreach: null,
    variantStep: null,
    outputs: null,
    route: null,
    confirm: false,
    notify: null,
    mcp: [],
    agent,
  };
}

const SHIPPED = `steps:
  - run: ./scripts/check.sh
  - run: ./scripts/ship.sh
`;

describe("FlowRunAgainService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let trust: TrustService;
  let scriptSteps: FlowScriptStepStartedEvent[];

  async function approved(script: string, content: string): Promise<void> {
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { [script]: content });
    await trust.approve({
      root: FLOW_BED_ROOT,
      script,
      content,
      fingerprint: trust.fingerprintOf(content),
    });
  }

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    trust = bed.module.get(TrustService);
    scriptSteps = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scriptSteps.push(event));
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "shipped", text: SHIPPED },
    ]);
    await approved("scripts/check.sh", CHECK);
    await approved("scripts/ship.sh", SHIP);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function shipped(): Promise<string> {
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/shipped",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(1);
    });
    const runId = scriptSteps[0]?.props.runId ?? "";
    await flows.scriptStepEnded({
      runId,
      seq: 0,
      status: "success",
      outputs: {},
    });
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(2);
    });
    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: "success",
      outputs: {},
    });
    return runId;
  }

  it("refuses a run again while nothing changed", async () => {
    const runId = await shipped();

    const view = await bed.module
      .get(QueryBus)
      .execute(new GetRunAgainQuery({ runId, from: "base" }));

    expect(view.rows.map((row) => [row.stepId, row.kept, row.reason])).toEqual([
      [view.rows[0]?.stepId, true, "unchanged"],
      [view.rows[1]?.stepId, true, "unchanged"],
    ]);
    expect(view.unchanged).toBe(true);
    await expect(
      bed.module
        .get(CommandBus)
        .execute(new RunFlowAgainCommand({ runId, from: "base", ab: null })),
    ).rejects.toThrow("nothing changed since the earlier run");
  });

  it("keeps the unchanged check and runs again the changed ship script", async () => {
    const runId = await shipped();
    await approved("scripts/ship.sh", SHIP_FIXED);

    const view = await bed.module
      .get(QueryBus)
      .execute(new GetRunAgainQuery({ runId, from: "base" }));
    const started = await bed.module
      .get(CommandBus)
      .execute(new RunFlowAgainCommand({ runId, from: "base", ab: null }));

    expect(view.number).toBe(2);
    expect(view.rows.map((row) => [row.kept, row.reason])).toEqual([
      [true, "unchanged"],
      [false, "changed"],
    ]);
    expect(view.unchanged).toBe(false);
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(3);
    });
    expect(scriptSteps[2]?.props.runId).not.toBe(runId);
    expect(scriptSteps[2]?.props.seq).toBe(1);
    expect(started).not.toBeNull();
  });

  it("takes the toolbar's choices of a run again from its first step run by the task's agent", async () => {
    await shipped();
    const run = FlowRunAggregate.start({
      id: "run-agents",
      taskId: TASK_ID,
      parent: null,
      sessionId: null,
      ref: { level: "project", repoPath: FLOW_BED_ROOT, name: "shipped" },
      source: { kind: "working-tree" },
      snapshot: {
        name: "shipped",
        argument: "",
        argumentSecret: false,
        inputs: [],
        skills: null,
        steps: [
          skillStep("draft", { agent: "codex", model: "default" }),
          skillStep("build", { agent: null, model: "sonnet" }),
        ],
        launch: null,
      },
      at: new Date("2026-12-01T10:00:00.000Z"),
    });

    const expand = await bed.module
      .get(FlowRunAgainService)
      .expandOf(run, { from: "base", goal: null });

    expect([expand.choices.model, expand.choices.effort]).toEqual([
      "sonnet",
      "low",
    ]);
  });
});
