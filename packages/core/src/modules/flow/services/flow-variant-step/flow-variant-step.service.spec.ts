import { EventBus, ofType } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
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
  return brokenAt(bed, { part, labels: ["api"] });
}

function brokenAt(
  bed: FlowBed,
  { part, labels }: { part: Broken; labels: readonly string[] },
): { repaired: () => void } {
  const disk = inMemoryDiskOf(bed);
  const add = bed.git.addDetachedWorktree.bind(bed.git);
  const clone = disk.clone.bind(disk);
  const adds = vi
    .spyOn(bed.git, "addDetachedWorktree")
    .mockImplementation((input) =>
      part === "worktree" && labels.some((label) => input.path.endsWith(label))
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

  it("plays the script of a lane that had no worktree in the one Retry makes, then merges every lane", async () => {
    const runId = await stoppedWithoutLane();
    vi.restoreAllMocks();

    await flows.rerunStep({ runId, seq: 1 });

    expect(started).toEqual([2, 1]);
    await laneEnds(runId, 1);
    await vi.waitFor(() => {
      expect(started).toEqual([2, 1, 4]);
    });
    expect(await taskFiles()).toEqual(["1.ts", "2.ts"]);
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
  const DONE = { status: "success", exists: true };
  const LANES = ["api", "web", "docs"];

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

  async function stoppedWithoutWorktreeOf(
    ...labels: readonly string[]
  ): Promise<{ runId: string; repaired: () => void }> {
    await launched("/lanes");
    const { repaired } = brokenAt(bed, { part: "worktree", labels });
    await flows.next({ sessionId: SESSION_ID, fromStep: 0 });
    await itemsAre(
      ...LANES.map((label) => (labels.includes(label) ? LOST : PLAYS)),
    );
    for (const [index, label] of LANES.entries()) {
      if (!labels.includes(label)) await itemEnds(index + 2);
    }
    await runStands();
    return { runId: (await storedRun()).id, repaired };
  }

  async function runStands(): Promise<void> {
    await vi.waitFor(async () => {
      expect((await storedRun()).status).toBe("waiting");
    });
  }

  async function laneAt(seq: number): Promise<string | null> {
    const lane = await bed.module
      .get(WorktreeService)
      .laneAt({ taskId: TASK_ID, runId: (await storedRun()).id, seq });
    return lane?.path ?? null;
  }

  it.each<Broken>(["worktree", "documents"])(
    "makes on Retry the worktree of a lane whose %s could not be made, from the step's start commit, and plays it",
    async (part) => {
      await launched("/lanes");
      const { repaired } = broken(bed, part);
      await flows.next({ sessionId: SESSION_ID, fromStep: 0 });
      await itemsAre(LOST, PLAYS, PLAYS);
      const worktrees = bed.module.get(WorktreeService);
      const task = (await worktrees.placeOf(TASK_ID))?.path ?? "";
      const folder = (await worktrees.taskFolderOf(TASK_ID)) ?? "";
      const disk = inMemoryDiskOf(bed);
      disk.put(`${task}/${folder}/plan.md`, "the plan\n");
      const kept = (await laneAt(3)) ?? "";
      bed.git.filesOf(kept).set("web.ts", "the work of web\n");
      await itemEnds(3);
      await itemEnds(4);
      await runStands();
      const before = await storedRun();
      repaired();
      const add = vi.spyOn(bed.git, "addDetachedWorktree");

      await flows.rerunStep({ runId: before.id, seq: 1 });

      await itemsAre(PLAYS, DONE, DONE);
      const made = (await laneAt(2)) ?? "";
      expect(
        add.mock.calls.map(([{ path, commit }]) => [path, commit]),
      ).toEqual([[made, before.stepAt(1)?.startCommit]]);
      expect(disk.read(`${made}/${folder}/plan.md`)).toBe("the plan\n");
      expect(await laneAt(3)).toBe(kept);
      expect(bed.git.filesOf(kept).get("web.ts")).toBe("the work of web\n");
      const after = await storedRun();
      expect(after.stepAt(2)?.failure).toBeNull();
      expect(after.stepAt(3)?.sessionId).toBe(before.stepAt(3)?.sessionId);
    },
  );

  it("fails the lane with the reason of the new try when its worktree cannot be made again, and the next Retry still works", async () => {
    const { runId, repaired } = await stoppedWithoutWorktreeOf("api");
    repaired();
    const { repaired: documentsBack } = broken(bed, "documents");

    await flows.rerunStep({ runId, seq: 2 });

    await itemsAre(LOST, DONE, DONE);
    await runStands();
    expect((await storedRun()).stepAt(2)?.failure).toMatch(
      /could not be cloned into the lane's worktree\.$/u,
    );
    expect(await laneAt(2)).toBeNull();
    documentsBack();

    await flows.rerunStep({ runId, seq: 2 });

    await itemsAre(PLAYS, DONE, DONE);
  });

  it("makes the worktrees of two lanes on one Retry, once each when it is clicked twice", async () => {
    const { runId, repaired } = await stoppedWithoutWorktreeOf("api", "docs");
    repaired();
    const again = vi.spyOn(bed.git, "addDetachedWorktree");

    await Promise.all([
      flows.rerunStep({ runId, seq: 2 }),
      flows.rerunStep({ runId, seq: 2 }),
    ]);

    await itemsAre(PLAYS, DONE, PLAYS);
    expect(again).toHaveBeenCalledTimes(2);
    expect((await storedRun()).stepAt(2)?.attempt).toBe(1);
  });

  it("opens a lane that has its worktree, edits included, without waiting for the one being made", async () => {
    await launched("/lanes");
    const { repaired } = broken(bed, "worktree");
    await flows.next({ sessionId: SESSION_ID, fromStep: 0 });
    await itemsAre(LOST, PLAYS, PLAYS);
    const web = (await laneAt(3)) ?? "";
    bed.git.filesOf(web).set("web.ts", "half done\n");
    const { id: runId } = await storedRun();
    await flows.stepFailed({ runId, seq: 3, reason: "crashed", err: null });
    await itemEnds(4);
    await runStands();
    repaired();
    const { release } = addHeld();

    const retried = flows.rerunStep({ runId, seq: 1 });

    await itemsAre({ status: "running", exists: false }, PLAYS, DONE);
    expect((await storedRun()).stepAt(2)?.sessionId).toBeNull();
    release();
    await retried;
    await itemsAre(PLAYS, PLAYS, DONE);
    expect(await laneAt(3)).toBe(web);
    expect(bed.git.filesOf(web).get("web.ts")).toBe("half done\n");
  });

  function addHeld(): { asked: Promise<null>; release: () => void } {
    const asked = Promise.withResolvers<null>();
    const held = Promise.withResolvers<null>();
    const add = bed.git.addDetachedWorktree.bind(bed.git);
    vi.spyOn(bed.git, "addDetachedWorktree").mockImplementation(
      async (input) => {
        asked.resolve(null);
        await held.promise;
        return add(input);
      },
    );
    return {
      asked: asked.promise,
      release: () => {
        held.resolve(null);
      },
    };
  }

  it("stops a run at once while Retry makes the worktree of a lane, and removes that worktree", async () => {
    const { runId, repaired } = await stoppedWithoutWorktreeOf("api");
    repaired();
    const { asked, release } = addHeld();
    const retried = flows.rerunStep({ runId, seq: 1 });
    await asked;

    await bed.module.get(FlowRunControlService).stop(runId);

    expect((await storedRun()).isOver()).toBe(true);
    release();
    await retried;
    await vi.waitFor(async () => {
      expect(
        await bed.module.get(WorktreeService).lanesOfTask(TASK_ID),
      ).toEqual([]);
    });
    expect((await storedRun()).stepAt(2)?.status).toBe("canceled");
  });

  it("leaves a lane to Retry when its task was turned off while its worktree was made, then plays it in that worktree", async () => {
    const { runId, repaired } = await stoppedWithoutWorktreeOf("api");
    repaired();
    const on = vi
      .spyOn(bed.module.get(FlowTaskTurnService), "isOn")
      .mockResolvedValue(false);

    await flows.rerunStep({ runId, seq: 1 });

    expect((await storedRun()).stepAt(2)).toMatchObject({
      status: "interrupted",
      sessionId: null,
    });
    const made = await laneAt(2);
    expect(made).not.toBeNull();
    on.mockRestore();
    await flows.rerunStep({ runId, seq: 1 });
    await itemsAre(PLAYS, DONE, DONE);
    expect(await laneAt(2)).toBe(made);
  });

  it("offers Retry again after Verdikt quit while it made the worktree of a lane", async () => {
    const { runId, repaired } = await stoppedWithoutWorktreeOf("api");
    const quitting = vi.spyOn(sessions, "isQuitting").mockReturnValue(true);
    await flows.rerunStep({ runId, seq: 1 });
    expect((await storedRun()).stepAt(2)?.status).toBe("running");
    quitting.mockRestore();
    repaired();

    await bed.module.get(FlowRunRecoveryService).recovered(runId);

    expect((await storedRun()).stepAt(2)).toMatchObject({
      status: "interrupted",
      sessionId: null,
    });
    await flows.rerunStep({ runId, seq: 1 });
    await itemsAre(PLAYS, DONE, DONE);
  });

  it("fails the lane, rather than leave it running, when the making of its worktree throws", async () => {
    const { runId, repaired } = await stoppedWithoutWorktreeOf("api");
    repaired();
    vi.spyOn(bed.module.get(WorktreeService), "addLanes").mockRejectedValueOnce(
      new Error("database gone"),
    );

    await flows.rerunStep({ runId, seq: 1 });

    await itemsAre(LOST, DONE, DONE);
    await runStands();
    expect((await storedRun()).stepAt(2)?.failure).toBe(
      "The worktree of this lane could not be made.",
    );
  });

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

const JUDGE = "#!/bin/sh\nexit 0\n";

const THREE_VARIANTS = SKILL_VARIANTS.replace(
  "      terse\n",
  "      terse\n      bold\n",
);

const JUDGED_VARIANTS = THREE_VARIANTS.replace(
  "  - choose:",
  `  - run: ./scripts/judge.sh
    id: judge
    outputs: { choice: { type: text } }
  - choose:`,
).replace("ask: Which one?", "answer: ${{ steps.judge.outputs }}");

const NESTED_VARIANTS = `steps:
  - skill: implement
  - flow: /inner
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one?
`;

const INNER = `steps:
  - skill: review
    then: goes-on
`;

const IN_APP = {
  kind: "person" as const,
  by: null,
  via: null,
  note: null,
  script: null,
};

describe("FlowVariantStepService, the conversations of the variants once one is kept", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let sessions: SessionService;
  let judged: FlowScriptStepStartedEvent["props"][];

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    sessions = bed.module.get(SessionService);
    judged = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe(({ props }) => judged.push(props));
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "asked", text: THREE_VARIANTS },
      { name: "judged", text: JUDGED_VARIANTS },
      { name: "nested", text: NESTED_VARIANTS },
      { name: "inner", text: INNER },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/judge.sh": JUDGE });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/judge.sh",
      content: JUDGE,
      fingerprint: trust.fingerprintOf(JUDGE),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function repository(): FlowRunRepositoryPort {
    return bed.module.get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
  }

  async function storedRun(): Promise<FlowRunAggregate> {
    const run = await repository().bySessionId(SESSION_ID);
    if (run === null) {
      throw new Error("the run is not stored");
    }
    return run;
  }

  async function sessionAt(seq: number): Promise<string> {
    return vi.waitUntil(async () => {
      const sessionId = (await storedRun()).stepAt(seq)?.sessionId ?? null;
      return sessionId !== null && (await sessions.titleOf(sessionId)) !== null
        ? sessionId
        : null;
    });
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
    await flows.next({ sessionId: SESSION_ID, fromStep: 0 });
  }

  async function played(prompt: string): Promise<string[]> {
    await launched(prompt);
    const ids: string[] = [];
    for (const seq of [2, 3, 4]) {
      const sessionId = await sessionAt(seq);
      ids.push(sessionId);
      await flows.next({ sessionId, fromStep: seq });
    }
    return ids;
  }

  async function asked(seq: number): Promise<string> {
    return vi.waitUntil(async () => {
      const run = await storedRun();
      return run.stepAt(seq)?.isIn("suspended") === true ? run.id : null;
    });
  }

  async function chosen(seq: number, answer: string): Promise<void> {
    const runId = await asked(seq);
    await bed.module
      .get(FlowStepAnswerService)
      .answered({ runId, seq, answer, fields: {}, answerer: IN_APP });
  }

  async function everyOneOn(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      await sessions.turn(id, "on");
    }
  }

  async function onAmong(ids: readonly string[]): Promise<string[]> {
    const views = (await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? [];
    return ids.filter(
      (id) => views.find((view) => view.id === id)?.state === "on",
    );
  }

  it("turns off those of the variants set aside when a person chooses, and leaves the kept one as it is", async () => {
    const ids = await played("/asked");
    await asked(5);
    await everyOneOn(ids);

    await chosen(5, "terse");

    await vi.waitFor(async () => {
      expect(await onAmong(ids)).toEqual([ids[1]]);
    });
  });

  it("turns them off when a script relays the answer", async () => {
    const ids = await played("/asked");
    const runId = await asked(5);
    await everyOneOn(ids);

    await flows.relayAnswer({
      runId,
      seq: 5,
      choice: "terse",
      answerer: {
        kind: "script",
        by: "@ana",
        via: "Slack",
        note: null,
        script: "scripts/notify.sh",
      },
    });

    await vi.waitFor(async () => {
      expect(await onAmong(ids)).toEqual([ids[1]]);
    });
  });

  it("turns them off when a judge decides alone", async () => {
    const ids = await played("/judged");
    await vi.waitFor(() => {
      expect(judged).toHaveLength(1);
    });
    await everyOneOn(ids);

    await flows.scriptStepEnded({
      runId: judged[0]?.runId ?? "",
      seq: 5,
      status: "success",
      outputs: { choice: "terse" },
    });

    await vi.waitFor(async () => {
      expect(await onAmong(ids)).toEqual([ids[1]]);
    });
  });

  it("turns none off when the kept variant could not be applied", async () => {
    const ids = await played("/asked");
    await asked(5);
    await everyOneOn(ids);
    vi.spyOn(bed.git, "mergeTrees").mockResolvedValue({ kind: "failed" });

    await chosen(5, "terse");

    await vi.waitFor(async () => {
      expect((await storedRun()).stepAt(5)?.status).toBe("failed");
    });
    expect(await onAmong(ids)).toEqual(ids);
  });

  it("keeps the choice when a conversation cannot be turned off", async () => {
    const ids = await played("/asked");
    await asked(5);
    await everyOneOn(ids);
    const turn = sessions.turn.bind(sessions);
    vi.spyOn(sessions, "turn").mockImplementation((id, state) =>
      id === ids[0] ? Promise.reject(new Error("no answer")) : turn(id, state),
    );

    await chosen(5, "terse");

    await vi.waitFor(async () => {
      expect(await onAmong(ids)).toEqual([ids[0], ids[1]]);
      expect((await storedRun()).status).toBe("success");
    });
  });

  it("turns off those of the sub-flow of a variant set aside", async () => {
    await launched("/nested");
    const { id: runId } = await storedRun();
    const ids: string[] = [];
    for (const count of [1, 2]) {
      const sessionId = await vi.waitUntil(async () => {
        const children = await repository().childrenOf([runId]);
        const id = children
          .find((child) => child.parent()?.seq === count + 1)
          ?.stepAt(0)?.sessionId;
        return id !== undefined &&
          id !== null &&
          (await sessions.titleOf(id)) !== null
          ? id
          : null;
      });
      ids.push(sessionId);
      await flows.replyEnded({
        sessionId,
        lastAssistantMessage: "Done.\n\n<verdikt-step-done/>",
        stepIndex: 0,
      });
    }
    await asked(4);
    await everyOneOn(ids);

    await chosen(4, "terse");

    await vi.waitFor(async () => {
      expect(await onAmong(ids)).toEqual([ids[1]]);
    });
  });
});
