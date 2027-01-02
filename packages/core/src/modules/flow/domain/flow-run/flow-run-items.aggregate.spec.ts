import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  InputValue,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const HANDED = new Date("2026-12-01T10:05:00.000Z");
const ENDED = new Date("2026-12-01T10:09:00.000Z");

const PLAN: SnapshotStep = {
  kind: "script",
  notify: null,
  confirm: false,
  id: "plan",
  script: {
    level: "project",
    root: "/code/platform",
    path: "scripts/plan.sh",
    fingerprint: "f1",
    content: "exit 0\n",
  },
  timeoutMs: 600_000,
  transition: "goes-on",
  foreach: null,
  variantStep: null,
  outputs: [
    {
      key: "packages",
      type: "text",
      required: true,
      secret: false,
      refresh: null,
      show: true,
    },
  ],
  route: null,
  secrets: [],
};

const UPGRADE: SnapshotStep = {
  kind: "skill",
  mcp: [],
  tools: [],
  agent: null,
  notify: null,
  confirm: false,
  id: "upgrade",
  skill: "upgrade",
  args: "${{ item }}",
  transition: "goes-on",
  model: "opus",
  effort: "high",
  session: "new",
  foreach: "${{ steps.plan.outputs.packages }}",
  variantStep: null,
  outputs: [
    {
      key: "version",
      type: "text",
      required: true,
      secret: false,
      refresh: null,
      show: true,
    },
  ],
  route: null,
};

const BUMP: SnapshotStep = {
  ...PLAN,
  id: "bump",
  script: { ...PLAN.script, path: "scripts/bump.sh" },
  foreach: "${{ steps.plan.outputs.packages }}",
  variantStep: null,
  outputs: [
    {
      key: "version",
      type: "text",
      required: false,
      secret: false,
      refresh: null,
      show: true,
    },
  ],
};

const REPORT: SnapshotStep = {
  ...UPGRADE,
  id: "report",
  skill: "report",
  args: null,
  foreach: null,
  variantStep: null,
  outputs: null,
};

function launched(
  steps: SnapshotStep[],
  inputs: InputValue[] = [],
): FlowRunAggregate {
  const snapshot: FlowSnapshot = {
    name: "upgrade-all",
    argument: "",
    argumentSecret: false,
    labels: [],
    inputs,
    steps,
    launch: null,
    skills: null,
    brought: [],
    skillVersions: [],
    toolTrust: null,
    outside: null,
  };
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    parent: null,
    sessionId: steps[0]?.kind === "skill" ? "session-0" : null,
    ref: { level: "project", repoPath: "/code/platform", name: "upgrade-all" },
    source: { kind: "working-tree" },
    snapshot,
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

function planned(steps: SnapshotStep[], packages: string): FlowRunAggregate {
  const run = launched([PLAN, ...steps]);
  run.scriptEnded({
    seq: 0,
    status: "success",
    outputs: { packages },
    nextSessionId: "session-1",
    at: HANDED,
  });
  return run;
}

function rowsOf(run: FlowRunAggregate) {
  return run.steps.map((step) => ({
    seq: step.seq,
    stepId: step.stepId,
    parentSeq: step.parentSeq,
    item: step.item,
    sessionId: step.sessionId,
    status: step.status,
  }));
}

describe("FlowRunAggregate over the items of a foreach step", () => {
  it("plays the first item as a step run under the step's own, in a new session", () => {
    const run = planned([UPGRADE, REPORT], '["react 19","vite 7","zod 4"]');

    expect(rowsOf(run)).toEqual([
      {
        seq: 0,
        stepId: "plan",
        parentSeq: null,
        item: null,
        sessionId: null,
        status: "success",
      },
      {
        seq: 1,
        stepId: "upgrade",
        parentSeq: null,
        item: null,
        sessionId: null,
        status: "running",
      },
      {
        seq: 2,
        stepId: "upgrade",
        parentSeq: 1,
        item: { index: 0, value: "react 19" },
        sessionId: "session-1",
        status: "running",
      },
    ]);
    expect(run.stepAt(1)?.items).toEqual(["react 19", "vite 7", "zod 4"]);
    expect(run.currentStep()?.seq).toBe(2);
  });

  it("plays the items one after another in list order, then returns their outputs in that order", () => {
    const run = planned([UPGRADE, REPORT], '["react 19","vite 7","zod 4"]');

    for (const [index, version] of ["19.0", "7.1", "4.0"].entries()) {
      const seq = 2 + index;
      run.recordOutput({
        seq,
        output: { key: "version", value: version },
        at: HANDED,
      });
      run.advance({
        fromSeq: seq,
        nextSessionId: `session-${String(index + 2)}`,
        at: ENDED,
      });
    }

    expect(
      rowsOf(run).map(({ seq, stepId, item, status }) => ({
        seq,
        stepId,
        item: item?.value ?? null,
        status,
      })),
    ).toEqual([
      { seq: 0, stepId: "plan", item: null, status: "success" },
      { seq: 1, stepId: "upgrade", item: null, status: "success" },
      { seq: 2, stepId: "upgrade", item: "react 19", status: "success" },
      { seq: 3, stepId: "upgrade", item: "vite 7", status: "success" },
      { seq: 4, stepId: "upgrade", item: "zod 4", status: "success" },
      { seq: 5, stepId: "report", item: null, status: "running" },
    ]);
    expect(run.stepAt(1)?.outputs).toEqual({
      version: '["19.0","7.1","4.0"]',
    });
    expect(run.runs().outputsBefore(5)).toEqual({
      plan: { outputs: { packages: '["react 19","vite 7","zod 4"]' } },
      upgrade: { outputs: { version: '["19.0","7.1","4.0"]' } },
    });
    expect(run.stepAt(5)?.round).toBe(0);
    expect(run.path().statuses()).toEqual(["success", "success", "running"]);
  });

  it("holds an item that has not returned a required output, and goes on to the next item once it is entered", () => {
    const run = planned([UPGRADE, REPORT], '["react 19","vite 7"]');

    run.advance({ fromSeq: 2, nextSessionId: "session-2", at: HANDED });

    expect(run.status).toBe("waiting");
    expect(run.heldFor(2)).toEqual(["version"]);

    const entered = run.entered({
      seq: 2,
      output: { key: "version", value: "19.0" },
      nextSessionId: "session-2",
      at: ENDED,
    });

    expect(entered.kind).toBe("next");
    expect(run.currentStep()?.item).toEqual({ index: 1, value: "vite 7" });
  });

  it("reads a list written one item per line, leaving out the blank lines", () => {
    const run = planned([BUMP], "react 19\n\n  vite 7  \n");

    expect(run.stepAt(1)?.items).toEqual(["react 19", "vite 7"]);
  });

  it("keeps an object of a JSON list as the item, whose label is its label field", () => {
    const run = planned(
      [BUMP],
      '[{"label":"react","to":"19"},{"label":"zod","to":"4"}]',
    );

    expect(run.stepAt(1)?.items).toEqual([
      { label: "react", to: "19" },
      { label: "zod", to: "4" },
    ]);
  });

  it("stops the step at a failing item: the step fails, the run waits, and the items after it are not played", () => {
    const run = planned([BUMP, REPORT], '["react 19","vite 7","zod 4"]');
    run.scriptEnded({
      seq: 2,
      status: "success",
      outputs: { version: "19.0" },
      nextSessionId: "session-2",
      at: HANDED,
    });

    const end = run.scriptEnded({
      seq: 3,
      status: "failed",
      outputs: {},
      nextSessionId: "session-3",
      at: ENDED,
    });

    expect(end).toEqual({ kind: "held" });
    expect(
      rowsOf(run).map(({ seq, item, status }) => ({
        seq,
        item: item?.value ?? null,
        status,
      })),
    ).toEqual([
      { seq: 0, item: null, status: "success" },
      { seq: 1, item: null, status: "failed" },
      { seq: 2, item: "react 19", status: "success" },
      { seq: 3, item: "vite 7", status: "failed" },
    ]);
    expect(run.stepAt(1)?.outputs).toEqual({ version: '["19.0",null]' });
    expect(run.status).toBe("waiting");
    expect(run.path().stop()).toEqual({ kind: "failed" });
  });

  it("fails an item refused at its start with no session, the step failing and the run waiting as at a failing item", () => {
    const run = planned([UPGRADE, REPORT], '["react 19","vite 7"]');

    expect(
      run.startFailed({ seq: 2, reason: "Unknown skill.", at: ENDED }),
    ).toBe(true);

    expect(rowsOf(run).slice(1)).toEqual([
      {
        seq: 1,
        stepId: "upgrade",
        parentSeq: null,
        item: null,
        sessionId: null,
        status: "failed",
      },
      {
        seq: 2,
        stepId: "upgrade",
        parentSeq: 1,
        item: { index: 0, value: "react 19" },
        sessionId: null,
        status: "failed",
      },
    ]);
    expect(run.status).toBe("waiting");
    expect(run.path().stop()).toEqual({ kind: "failed" });
    expect(
      run.startFailed({ seq: 2, reason: "Unknown skill.", at: ENDED }),
    ).toBe(false);
    expect(
      run.startFailed({ seq: 0, reason: "Unknown skill.", at: ENDED }),
    ).toBe(false);
  });

  it("gives its session to the skill step after a script step with an empty list", () => {
    const run = planned([BUMP, REPORT], "[]");

    expect(run.currentStep()).toMatchObject({
      stepId: "report",
      status: "running",
      sessionId: "session-1",
    });
  });

  it("ends a step with an empty list at once, with each output an empty list, and goes on", () => {
    const run = planned([UPGRADE, REPORT], "[]");

    expect(
      rowsOf(run).map(({ seq, stepId, status, sessionId }) => ({
        seq,
        stepId,
        status,
        sessionId,
      })),
    ).toEqual([
      { seq: 0, stepId: "plan", status: "success", sessionId: null },
      { seq: 1, stepId: "upgrade", status: "success", sessionId: null },
      { seq: 2, stepId: "report", status: "running", sessionId: "session-1" },
    ]);
    expect(run.stepAt(1)?.outputs).toEqual({ version: "[]" });
  });

  it("reads its list from a flow input when it is the first step", () => {
    const run = launched(
      [{ ...BUMP, foreach: "${{ inputs.packages }}" }],
      [{ name: "packages", value: "react\nzod", type: "text", secret: false }],
    );

    expect(run.stepAt(0)?.items).toEqual(["react", "zod"]);
    expect(run.currentStep()?.item).toEqual({ index: 0, value: "react" });
  });

  it("finishes the run after the last item of the last step", () => {
    const run = planned([BUMP], '["react 19"]');

    const end = run.scriptEnded({
      seq: 2,
      status: "success",
      outputs: { version: "19.0" },
      nextSessionId: null,
      at: ENDED,
    });

    expect(end).toEqual({ kind: "over", status: "success" });
    expect(run.stepAt(1)?.status).toBe("success");
    expect(run.stepAt(1)?.outputs).toEqual({ version: '["19.0"]' });
  });

  it("goes on from the session of the step before the foreach step for each of its items", () => {
    const run = launched([
      REPORT,
      { ...UPGRADE, foreach: "a\nb", outputs: null },
    ]);
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });

    run.advance({ fromSeq: 2, nextSessionId: "session-2", at: ENDED });

    expect(run.runs().sessionBefore(2)).toBe("session-0");
    expect(run.runs().sessionBefore(3)).toBe("session-0");
    expect(run.runs().stepBefore(2)?.seq).toBe(0);
    expect(run.runs().stepBefore(3)?.seq).toBe(2);
  });

  it("runs the foreach step again with its next item, once the one before waited", () => {
    const run = planned([UPGRADE, REPORT], '["react 19","vite 7"]');
    run.recordOutput({
      seq: 2,
      output: { key: "version", value: "19" },
      at: HANDED,
    });
    run.replyEnded({ seq: 2, marker: false, at: HANDED });
    expect(run.stepAt(1)?.status).toBe("waiting");

    run.advance({ fromSeq: 2, nextSessionId: "session-2", at: ENDED });

    expect(run.stepAt(3)?.status).toBe("running");
    expect(run.stepAt(1)?.status).toBe("running");
  });

  it("runs the foreach step again when a prompt reopens its last item while the run is paused, and Next step ends both", () => {
    const run = planned([UPGRADE, REPORT], '["react 19"]');
    run.pause(HANDED);
    run.recordOutput({
      seq: 2,
      output: { key: "version", value: "19" },
      at: HANDED,
    });
    run.advance({ fromSeq: 2, nextSessionId: "session-2", at: HANDED });
    expect(run.stepAt(1)?.status).toBe("success");

    expect(run.workStarted({ seq: 2, at: ENDED })).toBe(true);

    expect(run.stepAt(1)?.status).toBe("running");
    expect(run.stepAt(1)?.endedAt).toBeNull();

    run.replyEnded({ seq: 2, marker: false, at: ENDED });
    run.advance({ fromSeq: 2, nextSessionId: "session-3", at: ENDED });

    expect(rowsOf(run).map(({ seq, status }) => ({ seq, status }))).toEqual([
      { seq: 0, status: "success" },
      { seq: 1, status: "success" },
      { seq: 2, status: "success" },
    ]);
    expect(run.path().stop()).toEqual({ kind: "paused" });
  });

  it("keeps an item played again whose session was not created, interrupted with no session", () => {
    const run = planned([UPGRADE, REPORT], '["react 19","vite 7"]');
    run.recordOutput({
      seq: 2,
      output: { key: "version", value: "19" },
      at: HANDED,
    });
    run.advance({ fromSeq: 2, nextSessionId: "session-2", at: HANDED });
    run.interrupt(HANDED);
    run.rerun({ seq: 3, sessionId: "session-3", at: ENDED });

    expect(run.sessionNotCreated(3, ENDED)).toBe(true);

    expect(run.status).toBe("interrupted");
    expect(rowsOf(run).at(-1)).toMatchObject({
      seq: 3,
      status: "interrupted",
      sessionId: null,
    });
    expect(run.stepAt(2)?.status).toBe("success");
  });

  it("takes back the step after the items: the last item and its step wait again, and Next step starts that step once more", () => {
    const run = planned([UPGRADE, REPORT], '["react 19"]');
    run.recordOutput({
      seq: 2,
      output: { key: "version", value: "19" },
      at: HANDED,
    });
    run.advance({ fromSeq: 2, nextSessionId: "session-2", at: HANDED });
    run.saved();

    expect(run.takeBack(3, ENDED)).toBe(true);

    expect(run.status).toBe("waiting");
    expect(rowsOf(run).map(({ seq, status }) => ({ seq, status }))).toEqual([
      { seq: 0, status: "success" },
      { seq: 1, status: "waiting" },
      { seq: 2, status: "waiting" },
    ]);
    expect(run.stepAt(1)?.endedAt).toBeNull();
    expect(run.takenBack).toEqual([3]);
    expect(
      run.advance({ fromSeq: 2, nextSessionId: "session-3", at: ENDED }),
    ).toMatchObject({ seq: 3, sessionId: "session-3" });
  });
});
