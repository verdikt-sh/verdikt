import { EventBus, ofType } from "@nestjs/cqrs";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowRunReadService } from "@repo/core/modules/flow/services/flow-run-read/flow-run-read.service";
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

const SHIP = `steps:
  - run: ./scripts/check.sh
    id: check
  - flow: /final
`;

const FINAL = `steps:
  - run: ./scripts/tag.sh
    id: tag
  - run: ./scripts/tell.sh
    id: tell
`;

describe("FlowRunReadService", () => {
  let bed: FlowBed;
  let reads: FlowRunReadService;
  let started: FlowScriptStepStartedEvent["props"][];

  beforeEach(async () => {
    bed = await bootFlows();
    reads = bed.module.get(FlowRunReadService);
    started = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => started.push(event.props));
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "final", text: FINAL },
    ]);
    const scripts = {
      "scripts/check.sh": CHECK,
      "scripts/tag.sh": CHECK,
      "scripts/tell.sh": CHECK,
    };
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

  async function scriptStarted(path: string) {
    await vi.waitFor(() => {
      expect(started.some(({ script }) => script.path === path)).toBe(true);
    });
    const found = started.findLast(({ script }) => script.path === path);
    if (found === undefined) {
      throw new Error(`${path} did not start`);
    }
    return found;
  }

  async function playingChild() {
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/ship v2",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    const parent = await scriptStarted("scripts/check.sh");
    await bed.module.get(FlowService).scriptStepEnded({
      runId: parent.runId,
      seq: 0,
      status: "success",
      outputs: {},
    });
    const child = await scriptStarted("scripts/tag.sh");
    return { parentId: parent.runId, childId: child.runId };
  }

  it("lists only the parent run of a task, its flow: step telling the child run it plays", async () => {
    const { parentId, childId } = await playingChild();

    const runs = await reads.taskRuns([TASK_ID]);

    expect(runs.map(({ runId }) => runId)).toEqual([parentId]);
    expect(runs[0]?.steps.map(({ stepId, sub }) => ({ stepId, sub }))).toEqual([
      { stepId: "check", sub: null },
      {
        stepId: "final",
        sub: {
          runId: childId,
          flowName: "final",
          status: "running",
          stop: null,
          paused: false,
          stepIndex: 0,
          stepCount: 2,
          steps: [
            expect.objectContaining({
              seq: 0,
              stepId: "tag",
              status: "running",
              target: { kind: "step", runId: childId, seq: 0 },
            }),
          ],
        },
      },
    ]);
  });

  it("tells the detail of a sub-step the flow: step it plays in, and none for a step of the parent", async () => {
    const { parentId, childId } = await playingChild();

    await expect(
      reads.runStep({ runId: childId, seq: 0 }),
    ).resolves.toMatchObject({
      run: {
        runId: childId,
        flowName: "final",
        parent: {
          runId: parentId,
          flowName: "ship",
          stepId: "final",
          stepIndex: 1,
          stepCount: 2,
        },
      },
      seq: 0,
      taskId: TASK_ID,
    });
    await expect(
      reads.runStep({ runId: parentId, seq: 1 }),
    ).resolves.toMatchObject({ run: { parent: null } });
  });

  it("tells the trail of a step of a child run, from the flow: step that started it, and none for a step of the parent", async () => {
    const { parentId, childId } = await playingChild();

    await expect(reads.trailOf({ runId: childId, seq: 0 })).resolves.toEqual([
      "final",
      "tag",
    ]);
    await expect(reads.trailOf({ runId: parentId, seq: 0 })).resolves.toEqual(
      [],
    );
  });
});
