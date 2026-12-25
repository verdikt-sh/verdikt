import { EventBus, ofType } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { LANE_GONE } from "@repo/core/modules/flow/domain/flow/lane-failure.catalog";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { inMemoryDiskOf } from "@repo/core/test-utils/variant-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const PART = "#!/bin/sh\nexit 0\n";

const PARTS = `steps:
  - run: ./scripts/part.sh
    id: parts
    foreach: |
      api
      web
    workspace: own
  - merge: all
  - run: ./scripts/part.sh
    id: ship
`;

type Broken = "worktree" | "documents";

function broken(bed: FlowBed, part: Broken): { repaired: () => void } {
  const disk = inMemoryDiskOf(bed);
  const add = bed.git.addDetachedWorktree.bind(bed.git);
  const clone = disk.clone.bind(disk);
  const adds = vi
    .spyOn(bed.git, "addDetachedWorktree")
    .mockImplementation((input) =>
      part === "worktree" && input.path.endsWith("api")
        ? Promise.resolve(false)
        : add(input),
    );
  const clones = vi
    .spyOn(disk, "clone")
    .mockImplementation((input) =>
      part === "documents" && input.to.includes("parts-api/")
        ? Promise.resolve(false)
        : clone(input),
    );
  return {
    repaired: () => {
      adds.mockRestore();
      clones.mockRestore();
    },
  };
}

describe("FlowVariantStepService, a lane with no workspace", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let started: number[];

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    started = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe(({ props }) => started.push(props.seq));
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "parts", text: PARTS },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/part.sh": PART });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/part.sh",
      content: PART,
      fingerprint: trust.fingerprintOf(PART),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function storedRun(runId: string): Promise<FlowRunAggregate> {
    const run = await bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(runId);
    if (run === null) {
      throw new Error("the run is not stored");
    }
    return run;
  }

  async function laneEnds(runId: string, seq: number): Promise<void> {
    const lane = await bed.module
      .get(WorktreeService)
      .laneAt({ taskId: TASK_ID, runId, seq });
    bed.git.filesOf(lane?.path ?? "").set(`${String(seq)}.ts`, "done\n");
    await flows.scriptStepEnded({
      runId,
      seq,
      status: "success",
      outputs: {},
    });
  }

  async function stoppedWithoutLane(): Promise<string> {
    broken(bed, "worktree");
    const ready = vi.spyOn(flows, "variantsReady");
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/parts",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(() => {
      expect(started).toEqual([2]);
    });
    const runId = ready.mock.calls[0]?.[0].runId ?? "";
    await laneEnds(runId, 2);
    await vi.waitFor(async () => {
      expect((await storedRun(runId)).status).toBe("waiting");
    });
    return runId;
  }

  async function taskFiles(): Promise<string[]> {
    const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
    return [...bed.git.filesOf(place?.path ?? "").keys()].filter((path) =>
      /^\d\.ts$/u.test(path),
    );
  }

  it("keeps the work of the other lanes when a lane had no worktree and the step is skipped", async () => {
    const runId = await stoppedWithoutLane();

    await bed.module.get(FlowRunControlService).skip({ runId, seq: 2 });

    await vi.waitFor(() => {
      expect(started).toEqual([2, 4]);
    });
    expect(await taskFiles()).toEqual(["2.ts"]);
  });
});

const SESSION_ID = firstSessionOf(TASK_ID).id;

const SKILL_LANES = `steps:
  - skill: implement
  - skill: review
    id: parts
    foreach: |
      api
      web
      docs
    workspace: own
  - merge: all
`;

const REFUSED_LANE = `steps:
  - skill: implement
  - skill: review
    id: parts
    foreach: |
      [{"label": "api", "skill": "nope"}, {"label": "web"}]
    workspace: own
  - merge: all
`;

const SKILL_VARIANTS = `steps:
  - skill: implement
  - skill: review
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one?
`;

describe("FlowVariantStepService, a session that cannot be created", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let sessions: SessionService;

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    sessions = bed.module.get(SessionService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "lanes", text: SKILL_LANES },
      { name: "refused", text: REFUSED_LANE },
      { name: "variants", text: SKILL_VARIANTS },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function creationFails(...calls: readonly number[]): void {
    const startStep = sessions.startStep.bind(sessions);
    let call = 0;
    vi.spyOn(sessions, "startStep").mockImplementation((from, input) => {
      call += 1;
      return calls.includes(call)
        ? Promise.reject(new Error("no session"))
        : startStep(from, input);
    });
  }

  async function storedRun(): Promise<FlowRunAggregate> {
    const run = await bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    if (run === null) {
      throw new Error("the run is not stored");
    }
    return run;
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
    await vi.waitFor(storedRun);
  }

  async function itemsAre(
    ...expected: readonly { status: string; exists: boolean }[]
  ): Promise<void> {
    await vi.waitFor(async () => {
      const items = (await storedRun()).steps.filter(
        ({ parentSeq }) => parentSeq === 1,
      );
      const seen = await Promise.all(
        items.map(async ({ status, sessionId }) => ({
          status,
          exists:
            sessionId !== null && (await sessions.titleOf(sessionId)) !== null,
        })),
      );
      expect(seen).toEqual(expected);
    });
  }

  async function itemEnds(seq: number): Promise<void> {
    const sessionId = (await storedRun()).stepAt(seq)?.sessionId ?? "";
    await flows.next({ sessionId, fromStep: seq });
  }

  const PLAYS = { status: "running", exists: true };
  const LOST = { status: "failed", exists: false };

  it.each([
    { lane: "first", call: 1, expected: [LOST, PLAYS, PLAYS] },
    { lane: "last", call: 3, expected: [PLAYS, PLAYS, LOST] },
  ])(
    "opens the other lanes when the session of the $lane one cannot be created, and Retry gives it one",
    async ({ call, expected }) => {
      await launched("/lanes");
      creationFails(call);

      await flows.next({ sessionId: SESSION_ID, fromStep: 0 });

      await itemsAre(...expected);
      expect((await storedRun()).status).toBe("running");
      for (const seq of [2, 3, 4]) {
        if (seq !== call + 1) await itemEnds(seq);
      }
      await vi.waitFor(async () => {
        expect((await storedRun()).status).toBe("waiting");
      });
      const { id: runId } = await storedRun();
      await flows.rerunStep({ runId, seq: 1 });
      await itemsAre(
        ...expected.map((one) =>
          one === LOST ? PLAYS : { status: "success", exists: true },
        ),
      );
    },
  );

  it("opens the other lanes when the session of one cannot be created on Retry", async () => {
    await launched("/lanes");
    creationFails(1, 2, 3, 4);
    await flows.next({ sessionId: SESSION_ID, fromStep: 0 });
    await itemsAre(LOST, LOST, LOST);
    await vi.waitFor(async () => {
      expect((await storedRun()).status).toBe("waiting");
    });
    const { id: runId } = await storedRun();

    await flows.rerunStep({ runId, seq: 1 });

    await itemsAre(LOST, PLAYS, PLAYS);
  });

  it.each<Broken>(["worktree", "documents"])(
    "never plays a lane whose %s could not be made on Retry, and says to restart the run",
    async (part) => {
      await launched("/lanes");
      const { repaired } = broken(bed, part);
      await flows.next({ sessionId: SESSION_ID, fromStep: 0 });
      await itemsAre(LOST, PLAYS, PLAYS);
      await itemEnds(3);
      await itemEnds(4);
      await vi.waitFor(async () => {
        expect((await storedRun()).status).toBe("waiting");
      });
      repaired();
      const { id: runId } = await storedRun();

      await flows.rerunStep({ runId, seq: 1 });

      await vi.waitFor(async () => {
        const run = await storedRun();
        expect(run.status).toBe("waiting");
        expect(run.stepAt(2)).toMatchObject({
          status: "failed",
          sessionId: null,
          failure: LANE_GONE,
        });
      });
    },
  );

  it("fails a lane refused at its start alone, the others playing on", async () => {
    await launched("/refused");

    await flows.next({ sessionId: SESSION_ID, fromStep: 0 });

    await itemsAre({ status: "failed", exists: false }, PLAYS);
    const run = await storedRun();
    expect(run.status).toBe("running");
    expect(run.stepAt(1)?.status).toBe("running");
  });

  it("goes on to the choice among the variants that succeeded when the session of the next one cannot be created", async () => {
    await launched("/variants");
    creationFails(2);
    await flows.next({ sessionId: SESSION_ID, fromStep: 0 });
    await itemsAre(PLAYS);

    await itemEnds(2);

    await itemsAre({ status: "success", exists: true }, LOST);
    await vi.waitFor(async () => {
      const run = await storedRun();
      expect(run.status).toBe("suspended");
      expect(run.currentStep()?.stepId).toBe("pick");
    });
  });
});
