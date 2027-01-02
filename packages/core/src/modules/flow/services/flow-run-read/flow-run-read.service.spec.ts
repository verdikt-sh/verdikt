import { EventBus, ofType } from "@nestjs/cqrs";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { StepAttemptsVO } from "@repo/core/modules/flow/domain/flow-run/step-attempts/step-attempts.vo";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { flowSnapshotJson } from "@repo/core/modules/flow/mappers/flow-snapshot.mapper";
import { FlowRunReadService } from "@repo/core/modules/flow/services/flow-run-read/flow-run-read.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { forkSkill } from "@repo/core/test-utils/fork-run-testing";
import { queriesOn } from "@repo/core/test-utils/query-count";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const CHECK = "#!/bin/sh\nexit 0\n";

const SHIP = `steps:
  - run: ./scripts/check.sh
    id: check
  - flow: /final
`;

const SHIP_ON = `${SHIP}  - run: ./scripts/last.sh
    id: last
`;

const FINAL = `steps:
  - run: ./scripts/tag.sh
    id: tag
  - run: ./scripts/tell.sh
    id: tell
`;

const TRY = `version: 2
steps:
  - skill: implement
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one goes on?
`;

const EACH = `inputs:
  variants:
    type: list
    default: |
      careful
      terse
steps:
  - flow: /final
    id: try
    foreach: \${{ inputs.variants }}
`;

function idOf(index: number): string {
  return `0190a3c2-7b1e-7c00-a000-${String(index).padStart(12, "0")}`;
}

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
      { name: "ship-on", text: SHIP_ON },
      { name: "final", text: FINAL },
    ]);
    const scripts = {
      "scripts/check.sh": CHECK,
      "scripts/tag.sh": CHECK,
      "scripts/tell.sh": CHECK,
      "scripts/last.sh": CHECK,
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

  describe("the flow names of many tasks", () => {
    const TASKS = Array.from({ length: 120 }, (_, index) => idOf(index));
    const EARLY = new Date("2026-12-03T10:00:00.000Z");
    const LATE = new Date("2026-12-03T11:00:00.000Z");
    const SNAPSHOT = flowSnapshotJson(new StepIdDomainService()).stringify({
      name: "ship",
      argument: "",
      argumentSecret: false,
      labels: [],
      inputs: [],
      steps: [],
      launch: null,
      skills: null,
      brought: [],
      skillVersions: [],
      toolTrust: null,
      outside: null,
    });

    async function haveRuns(
      runs: readonly {
        id: number;
        flow: string;
        taskId: string;
        at: Date;
        parent?: string;
        snapshot?: string;
      }[],
    ): Promise<void> {
      await bed.module
        .get<symbol, FlowDb>(FLOW_DB)
        .insertInto("flow_run")
        .values(
          runs.map(({ id, flow, taskId, at, parent = null, snapshot }) => ({
            id: idOf(1000 + id),
            task_id: taskId,
            parent_run_id: parent,
            parent_seq: parent === null ? null : 0,
            flow_name: flow,
            flow_level: "project" as const,
            flow_repo_path: FLOW_BED_ROOT,
            flow_snapshot: snapshot ?? SNAPSHOT,
            status: "success" as const,
            started_at: at,
            updated_at: at,
          })),
        )
        .execute();
    }

    it("names each task by its oldest run that can be read, sub-flows left out", async () => {
      const [several = "", nested = "", broken = "", lost = "", none = ""] =
        TASKS;
      await haveRuns([
        { id: 1, flow: "second", taskId: several, at: LATE },
        { id: 2, flow: "first", taskId: several, at: EARLY },
        {
          id: 3,
          flow: "inside",
          taskId: nested,
          at: EARLY,
          parent: idOf(1002),
        },
        { id: 4, flow: "outside", taskId: nested, at: LATE },
        {
          id: 5,
          flow: "unreadable",
          taskId: broken,
          at: EARLY,
          snapshot: "{not json",
        },
        { id: 6, flow: "readable", taskId: broken, at: LATE },
        {
          id: 7,
          flow: "alone",
          taskId: lost,
          at: EARLY,
          snapshot: "{not json",
        },
      ]);

      const names = await reads.flowNamesOf([
        several,
        nested,
        broken,
        lost,
        none,
      ]);

      expect(Object.fromEntries(names)).toEqual({
        [several]: "first",
        [nested]: "outside",
        [broken]: "readable",
      });
    });

    it("takes the run with the last id among those started at the same time, readable ones only", async () => {
      const [same = "", broken = ""] = TASKS;
      const snapshot = "{not json";
      await haveRuns([
        { id: 1, flow: "one", taskId: same, at: EARLY },
        { id: 2, flow: "two", taskId: same, at: EARLY },
        { id: 3, flow: "three", taskId: broken, at: EARLY },
        { id: 4, flow: "four", taskId: broken, at: EARLY },
        { id: 5, flow: "five", taskId: broken, at: EARLY, snapshot },
        { id: 6, flow: "six", taskId: broken, at: LATE },
      ]);

      const names = await reads.flowNamesOf([same, broken]);

      expect(Object.fromEntries(names)).toEqual({
        [same]: "two",
        [broken]: "four",
      });
    });

    it("leaves out a run whose step cannot be read, however many there are", async () => {
      const [broken = "", lost = ""] = TASKS;
      await haveRuns([
        { id: 1, flow: "first", taskId: broken, at: EARLY },
        { id: 2, flow: "second", taskId: broken, at: EARLY },
        { id: 3, flow: "third", taskId: broken, at: LATE },
        { id: 4, flow: "alone", taskId: lost, at: EARLY },
      ]);
      await bed.module
        .get<symbol, FlowDb>(FLOW_DB)
        .insertInto("flow_run_step")
        .values(
          [1, 2, 4].map((id) => ({
            run_id: idOf(1000 + id),
            seq: 0,
            step_id: "check",
            round: 1,
            status: "success" as const,
            started_at: EARLY,
            output_json: "{not json",
          })),
        )
        .execute();

      const names = await reads.flowNamesOf([broken, lost]);

      expect(Object.fromEntries(names)).toEqual({ [broken]: "third" });
    });

    it("lets the host answer other calls while it reads them", async () => {
      await haveRuns(
        TASKS.map((taskId, id) => ({ id, flow: "ship", taskId, at: EARLY })),
      );
      const seen = { done: false, answeredBefore: false };
      setImmediate(() => {
        seen.answeredBefore = !seen.done;
      });

      const names = await reads.flowNamesOf(TASKS);
      seen.done = true;
      await eventLoopTurn();

      expect(names.size).toBe(TASKS.length);
      expect(seen.answeredBefore).toBe(true);
    });
  });

  async function stepPlacesOf(sessionIds: readonly string[]) {
    const steps = await reads.costStepsOf(sessionIds);
    return [...steps].map(([sessionId, { runId, seq, attempt }]) => [
      sessionId,
      runId,
      seq,
      attempt,
    ]);
  }

  describe("the step each of many sessions plays", () => {
    const AT = new Date("2026-12-03T10:00:00.000Z");
    const SNAPSHOT = flowSnapshotJson(new StepIdDomainService()).stringify({
      name: "ship",
      argument: "",
      argumentSecret: false,
      labels: [],
      inputs: [],
      steps: ["plan", "build", "check"].map(forkSkill),
      launch: null,
      skills: null,
      brought: [],
      skillVersions: [
        { skill: "plan", level: "project", digest: "p1" },
        { skill: "build", level: "personal", digest: "b1" },
      ],
      toolTrust: null,
      outside: null,
    });

    interface StepRow {
      step: string;
      session: string | null;
      parent?: number;
      earlier?: (string | null)[];
    }

    async function haveRun(
      steps: readonly StepRow[],
      { index = 1, flow = "ship", personal = false } = {},
    ): Promise<string> {
      const db = bed.module.get<symbol, FlowDb>(FLOW_DB);
      const id = idOf(index);
      await db
        .insertInto("flow_run")
        .values({
          id,
          task_id: TASK_ID,
          flow_name: flow,
          flow_level: personal ? "personal" : "project",
          flow_repo_path: personal ? null : FLOW_BED_ROOT,
          flow_snapshot: SNAPSHOT,
          status: "success",
          started_at: AT,
          updated_at: AT,
        })
        .execute();
      await db
        .insertInto("flow_run_step")
        .values(
          steps.map(({ step, session, parent = null, earlier = [] }, seq) => ({
            run_id: id,
            seq,
            step_id: step,
            round: 0,
            parent_seq: parent,
            attempt: earlier.length,
            session_id: session,
            status: "success" as const,
            started_at: AT,
            ended_at: AT,
          })),
        )
        .execute();
      const attempts = steps.flatMap(({ earlier = [] }, seq) =>
        earlier.map((session, attempt) => ({
          run_id: id,
          seq,
          attempt,
          session_id: session,
          status: "failed" as const,
          started_at: AT,
          ended_at: AT,
        })),
      );
      if (attempts.length > 0) {
        await db.insertInto("flow_step_attempt").values(attempts).execute();
      }
      return id;
    }

    it("is the one of the first run that has the session, in the order of their ids, whichever was written or asked first", async () => {
      await haveRun([{ step: "plan", session: "shared" }], { index: 2 });
      const first = await haveRun([
        { step: "plan", session: "alone" },
        { step: "build", session: null, earlier: ["shared"] },
      ]);
      await haveRun([{ step: "check", session: "shared" }], { index: 3 });
      await haveRun([{ step: "check", session: "last" }], { index: 4 });

      await expect(stepPlacesOf(["last", "shared", "alone"])).resolves.toEqual([
        ["last", idOf(4), 0, 0],
        ["shared", first, 1, 0],
        ["alone", first, 0, 0],
      ]);
    });

    it("is the first step of the run the session played, and in it the earliest attempt", async () => {
      const run = await haveRun([
        { step: "plan", session: null },
        {
          step: "plan",
          session: "goes-on",
          earlier: ["cut", null, "goes-on", "goes-on"],
        },
        { step: "build", session: "goes-on" },
        { step: "check", session: "cut" },
        { step: "check", session: "retried", earlier: ["other"] },
      ]);

      await expect(
        stepPlacesOf(["cut", "goes-on", "retried", "other"]),
      ).resolves.toEqual([
        ["cut", run, 1, 0],
        ["goes-on", run, 1, 2],
        ["retried", run, 4, 1],
        ["other", run, 4, 0],
      ]);
    });

    it("is the item of the session when a step runs once per item, and tells the skill and where it and the flow come from", async () => {
      const run = await haveRun(
        [
          { step: "build", session: null },
          { step: "build", session: "one", parent: 0 },
          { step: "build", session: "two", parent: 0 },
          { step: "gone", session: "lost" },
        ],
        { flow: "mine", personal: true },
      );
      const common = {
        runId: run,
        attempt: 0,
        flow: "mine",
        flowPersonal: true,
      };
      const build = {
        ...common,
        name: "build",
        skill: "build",
        skillPersonal: true,
      };

      await expect(
        reads.costStepsOf(["one", "two", "lost", "unknown", "two"]),
      ).resolves.toEqual(
        new Map([
          ["one", { ...build, seq: 1 }],
          ["two", { ...build, seq: 2 }],
          [
            "lost",
            {
              ...common,
              seq: 3,
              name: "gone",
              skill: null,
              skillPersonal: false,
            },
          ],
        ]),
      );
      await expect(reads.costStepsOf([])).resolves.toEqual(new Map());
    });

    it("is found by looking at each step once, however many sessions are asked", async () => {
      const RUNS = 40;
      const sessions = Array.from({ length: RUNS }, (_, index) => [
        `plan-${String(index)}`,
        `build-${String(index)}`,
      ]);
      for (const [index, [plan = "", build = ""]] of sessions.entries()) {
        await haveRun(
          [
            { step: "plan", session: plan },
            { step: "build", session: build },
          ],
          { index: index + 1 },
        );
      }
      const looks = vi.spyOn(StepAttemptsVO.prototype, "sessionIds");

      const steps = await reads.costStepsOf(sessions.flat());
      const looked = looks.mock.calls.length;
      looks.mockRestore();

      expect([...steps.keys()]).toEqual(sessions.flat());
      expect(looked).toBeLessThanOrEqual(RUNS * 2);
    });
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
  }

  async function playingChild(prompt = "/ship v2") {
    await launch(prompt);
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

  it("asks the lanes once for the runs of many tasks", async () => {
    const { parentId } = await playingChild();
    const others = Array.from(
      { length: 20 },
      (_, index) =>
        `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "9")}`,
    );

    let runs: string[] = [];
    const queries = await queriesOn("lane_worktree", async () => {
      runs = (await reads.taskRuns([...others, TASK_ID])).map(
        ({ runId }) => runId,
      );
    });

    expect(runs).toEqual([parentId]);
    expect(queries).toHaveLength(1);
  });

  it("tells the step each session plays for its cost, in as many queries as for one, and nothing for a session of no run", async () => {
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "try", text: TRY },
    ]);
    await launch("/try v2");
    const { runId, played } = await vi.waitFor(async () => {
      const [run] = await reads.taskRuns([TASK_ID]);
      const ids = (run?.steps ?? []).flatMap(({ target }) =>
        target.kind === "session" ? [target.sessionId] : [],
      );
      expect(ids.length).toBeGreaterThan(0);
      return { runId: run?.runId, played: ids };
    });
    const others = Array.from({ length: 20 }, (_, index) => `other-${index}`);

    const one = await queriesOn(["flow_run", "flow_run_step"], () =>
      reads.costStepsOf(played.slice(0, 1)),
    );
    let steps: Awaited<ReturnType<typeof reads.costStepsOf>> = new Map();
    const many = await queriesOn(["flow_run", "flow_run_step"], async () => {
      steps = await reads.costStepsOf([...others, ...played]);
    });

    expect(many).toHaveLength(one.length);
    expect([...steps.keys()]).toEqual(played);
    expect(steps.get(played[0] ?? "")).toEqual({
      runId,
      seq: 1,
      attempt: 0,
      flow: "try",
      flowPersonal: false,
      name: "try",
      skill: "implement",
      skillPersonal: false,
    });
  });

  it("tells what many sessions play in as many queries as for one, as the run of each tells it", async () => {
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "try", text: TRY },
    ]);
    await launch("/try v2");
    const played = await vi.waitFor(async () => {
      const [run] = await reads.taskRuns([TASK_ID]);
      const ids = (run?.steps ?? []).flatMap(({ target }) =>
        target.kind === "session" ? [target.sessionId] : [],
      );
      expect(ids.length).toBeGreaterThan(0);
      return ids;
    });
    const others = Array.from({ length: 20 }, (_, index) => `other-${index}`);

    const one = await queriesOn(["flow_run", "flow_run_step"], () =>
      reads.playsOf(played.slice(0, 1)),
    );
    let plays: Awaited<ReturnType<typeof reads.playsOf>> = new Map();
    const many = await queriesOn(["flow_run", "flow_run_step"], async () => {
      plays = await reads.playsOf([...others, ...played]);
    });

    expect(many).toHaveLength(one.length);
    expect([...plays.keys()]).toEqual(played);
    for (const sessionId of played) {
      const run = await reads.run(sessionId);
      expect(plays.get(sessionId)).toEqual({
        flowName: "try",
        skill: "implement",
        done: run?.done,
        next: run?.next,
      });
    }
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

  it("goes from the last step of an ended child run to the step of the parent after it, once it has one", async () => {
    const { parentId, childId } = await playingChild("/ship-on v2");
    const flows = bed.module.get(FlowService);
    const nextOf = async (seq: number) =>
      (await reads.runStep({ runId: childId, seq }))?.run.next;
    await expect(nextOf(0)).resolves.toBeNull();

    await flows.scriptStepEnded({
      runId: childId,
      seq: 0,
      status: "success",
      outputs: {},
    });
    await vi.waitFor(async () => {
      await expect(nextOf(0)).resolves.toEqual({
        kind: "step",
        runId: childId,
        seq: 1,
      });
    });
    await expect(nextOf(1)).resolves.toBeNull();

    await flows.scriptStepEnded({
      runId: childId,
      seq: 1,
      status: "success",
      outputs: {},
    });
    await scriptStarted("scripts/last.sh");
    await expect(nextOf(1)).resolves.toEqual({
      kind: "step",
      runId: parentId,
      seq: 2,
    });
    await expect(nextOf(0)).resolves.toMatchObject({ runId: childId });
  });

  it("awaits the script of a running script step until that attempt began, and none for a step that ended or plays no script", async () => {
    const { parentId, childId } = await playingChild();

    await expect(
      reads.awaitsScript({ runId: childId, seq: 0, begun: null }),
    ).resolves.toBe(true);
    await expect(
      reads.awaitsScript({ runId: childId, seq: 0, begun: 0 }),
    ).resolves.toBe(false);
    for (const seq of [0, 1]) {
      await expect(
        reads.awaitsScript({ runId: parentId, seq, begun: null }),
      ).resolves.toBe(false);
    }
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

  it("names the variant a session plays", async () => {
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "try", text: TRY },
    ]);
    await launch("/try v2");
    const sessionId = await vi.waitFor(async () => {
      const [run] = await reads.taskRuns([TASK_ID]);
      const target = run?.steps.find(
        ({ item }) => item?.label === "careful",
      )?.target;
      if (target?.kind !== "session") {
        throw new Error("no session plays the first variant yet");
      }
      return target.sessionId;
    });

    await expect(reads.itemLabelOf({ sessionId })).resolves.toBe("careful");
    await expect(
      reads.itemLabelOf({ sessionId: "0190a3c2-7b1e-7c00-9000-0000000000ff" }),
    ).resolves.toBeNull();
  });

  it("gives the folder of each variant of a task once, not chosen yet while the run plays", async () => {
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "try", text: TRY },
    ]);
    await launch("/try v2");

    await vi.waitFor(async () => {
      await expect(reads.variantFolders(TASK_ID)).resolves.toEqual(
        ["careful", "terse"].map((slug) => ({
          dir: `.verdikt/runs/r1/try/${slug}`,
          kept: null,
          over: false,
        })),
      );
    });
    await expect(
      reads.variantFolders("0190a3c2-7b1e-7c00-8000-0000000000ff"),
    ).resolves.toEqual([]);
  });

  it("names the variant a step of a child run plays in", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "each", text: EACH },
      { name: "final", text: FINAL },
      { name: "ship", text: SHIP },
    ]);
    await launch("/each");
    const { runId } = await scriptStarted("scripts/tag.sh");

    await expect(reads.itemLabelOf({ runId, seq: 0 })).resolves.toBe("careful");
  });

  it("names no variant for a step that plays in none", async () => {
    const { childId } = await playingChild();

    await expect(
      reads.itemLabelOf({ runId: childId, seq: 0 }),
    ).resolves.toBeNull();
  });

  it("says a run waits on its failed step, until the step runs again", async () => {
    await launch("/ship v2");
    const { runId } = await scriptStarted("scripts/check.sh");
    await expect(reads.waitsOnFailedStep(runId)).resolves.toBe(false);

    const flows = bed.module.get(FlowService);
    await flows.scriptStepEnded({
      runId,
      seq: 0,
      status: "failed",
      outputs: {},
    });
    await expect(reads.waitsOnFailedStep(runId)).resolves.toBe(true);

    await flows.rerunStep({ runId, seq: 0 });
    await expect(reads.waitsOnFailedStep(runId)).resolves.toBe(false);
  });

  it("lists every question open in a task at once, those of a sub-flow and of another run included", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "review", text: "steps:\n  - ask: Ship it?\n" },
      { name: "outer", text: "steps:\n  - flow: /inner\n" },
      { name: "inner", text: "steps:\n  - ask: Which reviewer?\n" },
    ]);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/review",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await addFlowSession(bed, {
      id: "0190a3c2-7b1e-7c00-9000-0000000000a2",
      taskId: TASK_ID,
      prompt: "/outer",
      agent: null,
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });

    const asks = await vi.waitFor(async () => {
      const open = await reads.openAsks(TASK_ID);
      expect(open).toHaveLength(2);
      return open;
    });
    expect(asks.map(({ question }) => question)).toEqual([
      "Ship it?",
      "Which reviewer?",
    ]);

    const [first] = asks;
    const runId = first?.askId.split("/")[0] ?? "";
    await expect(
      bed.module.get(FlowService).relayAnswer({
        runId,
        seq: 0,
        choice: "ok",
        answerer: {
          kind: "script",
          by: null,
          via: null,
          note: null,
          script: "scripts/notify.sh",
        },
      }),
    ).resolves.toBe("answered");

    await expect(reads.openAsks(TASK_ID)).resolves.toEqual([asks[1]]);
  });
});
