import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotScriptStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  MergeReport,
  SnapshotMergeStep,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-01T10:05:00.000Z");

function script(id: string): SnapshotScriptStep {
  return {
    kind: "script",
    confirm: false,
    foreach: null,
    variantStep: null,
    id,
    script: {
      level: "project",
      root: "/code/platform",
      path: `scripts/${id}.sh`,
      fingerprint: "f1",
      content: "exit 0\n",
    },
    timeoutMs: 600_000,
    transition: "goes-on",
    outputs: null,
    route: null,
    secrets: [],
    notify: null,
  };
}

const PARTS: SnapshotStep = {
  ...script("parts"),
  foreach: "api\nweb\ndocs",
  variantStep: { keep: "artifacts", state: [], budget: null, workspace: "own" },
};

const MERGE: SnapshotMergeStep = {
  kind: "merge",
  id: "merge",
  joins: "parts",
  resolve: { model: "sonnet", effort: "medium", always: false },
  transition: "goes-on",
  foreach: null,
  outputs: null,
  route: null,
  notify: null,
};

const SHIP = script("ship");

const MERGED: MergeReport = {
  checked: [
    { lane: "api", outcome: "merged", conflict: null },
    { lane: "web", outcome: "merged", conflict: null },
    { lane: "docs", outcome: "merged", conflict: null },
  ],
  commit: "c9",
  failure: null,
};

const DOCS_CONFLICT = {
  lane: "docs",
  outcome: "conflict",
  paths: ["docs/api.md"],
  hunks: 1,
  before: "c8",
} as const;

const CONFLICT: MergeReport = {
  checked: [
    { lane: "api", outcome: "merged", conflict: null },
    { lane: "web", outcome: "merged", conflict: null },
    { ...DOCS_CONFLICT, paths: [...DOCS_CONFLICT.paths] },
  ],
  commit: null,
  failure: null,
};

const RESOLVED: MergeReport = {
  checked: [
    { lane: "api", outcome: "merged", conflict: null },
    { lane: "web", outcome: "merged", conflict: null },
    {
      lane: "docs",
      outcome: "merged",
      conflict: { paths: ["docs/api.md"], hunks: 1 },
    },
  ],
  commit: "c9",
  failure: null,
};

const LEFT_OUT: MergeReport = {
  checked: [
    { lane: "api", outcome: "merged", conflict: null },
    { lane: "web", outcome: "merged", conflict: null },
    {
      lane: "docs",
      outcome: "left-out",
      conflict: { paths: ["docs/api.md"], hunks: 1 },
    },
  ],
  commit: "c8",
  failure: null,
};

function launched(always = false): FlowRunAggregate {
  const snapshot: FlowSnapshot = {
    name: "parts",
    argument: "",
    argumentSecret: false,
    inputs: [],
    steps: [PARTS, { ...MERGE, resolve: { ...MERGE.resolve, always } }, SHIP],
    launch: null,
    skills: null,
    brought: [],
    skillVersions: [],
  };
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    sessionId: null,
    key: "r1",
    parent: null,
    ref: { level: "project", repoPath: "/code/platform", name: "parts" },
    source: { kind: "working-tree" },
    snapshot,
    at: LAUNCHED,
  });
  run.saved();
  run.variantsReady({
    seq: 0,
    outcome: { kind: "lanes", commit: "c0", failed: [] },
    nextSessionId: null,
    at: LATER,
  });
  return run;
}

function lanesEnded(
  statuses: ("success" | "failed")[] = ["success", "success", "success"],
  always = false,
): FlowRunAggregate {
  const run = launched(always);
  for (const [index, status] of statuses.entries()) {
    run.scriptEnded({
      seq: index + 1,
      status,
      outputs: {},
      nextSessionId: null,
      at: LATER,
    });
  }
  run.variantSetAside({
    seq: 0,
    outcome: { kind: "set-aside" },
    nextSessionId: null,
    at: LATER,
  });
  return run;
}

function merged(
  run: FlowRunAggregate,
  { report, seq = 4 }: { report: MergeReport; seq?: number },
) {
  return run.lanesMerged({
    seq,
    outcome: report,
    nextSessionId: "s-next",
    at: LATER,
  });
}

function conflicted(): FlowRunAggregate {
  const run = lanesEnded();
  merged(run, { report: CONFLICT });
  return run;
}

function heldOnMarkers(): FlowRunAggregate {
  const run = conflicted();
  run.replyEnded({ seq: 5, marker: false, at: LATER });
  merged(run, { report: CONFLICT });
  return run;
}

function checkOf(run: FlowRunAggregate) {
  const request = run.variantRequest();
  return request?.kind === "checking"
    ? { seq: request.seq, lane: request.lane, leaves: request.leaves }
    : null;
}

function lanesOf(run: FlowRunAggregate) {
  const request = run.variantRequest();
  return request?.kind === "merging"
    ? request.lanes.map(({ place, merges }) => [place.label, merges])
    : null;
}

describe("FlowRunAggregate, a merge: all step", () => {
  it("enters the merge step once the lanes are set aside and asks to merge every lane, in the file's order, from the start snapshot", () => {
    const run = lanesEnded();

    expect(run.currentStep()?.stepId).toBe("merge");
    expect(run.variantPhase()).toStrictEqual({ kind: "merging", seq: 4 });
    expect(run.variantRequest()).toMatchObject({
      kind: "merging",
      seq: 4,
      start: "c0",
      variantStep: { workspace: "own" },
      laneSeqs: [1, 2, 3],
    });
    expect(lanesOf(run)).toEqual([
      ["api", true],
      ["web", true],
      ["docs", true],
    ]);
    expect(run.liveSeqs()).toEqual([4]);
  });

  it("keeps the report and goes on to the next step when every lane merged", () => {
    const run = lanesEnded();

    const gone = merged(run, { report: MERGED });

    expect(gone).toMatchObject({ kind: "next" });
    expect(run.stepAt(4)?.status).toBe("success");
    expect(run.stepAt(4)?.merge).toStrictEqual(MERGED);
    expect(run.currentStep()?.stepId).toBe("ship");
    expect(run.variantPhase()).toBeNull();
  });

  it("ignores a report for a step that is not merging", () => {
    const run = lanesEnded();

    expect(merged(run, { report: MERGED, seq: 2 })).toStrictEqual({
      kind: "ignored",
    });
    merged(run, { report: MERGED });

    expect(merged(run, { report: MERGED })).toStrictEqual({ kind: "ignored" });
  });

  it("opens a resolve child of the merge step with a new session on a conflict, the merge step still running", () => {
    const run = lanesEnded();

    const gone = merged(run, { report: CONFLICT });

    expect(gone).toMatchObject({
      kind: "next",
      step: { seq: 5, parentSeq: 4, stepId: "merge", sessionId: "s-next" },
    });
    expect(run.stepAt(4)?.status).toBe("running");
    expect(run.stepAt(4)?.merge).toStrictEqual(CONFLICT);
    expect(run.resolvesAt(5)).toStrictEqual({
      kind: "resolve",
      lane: "docs",
      paths: ["docs/api.md"],
      hunks: 1,
    });
    expect(run.resolvesAt(4)).toBeNull();
    expect(run.variantRequest()).toBeNull();
    expect(run.liveSeqs()).toEqual([5]);
  });

  it("asks to check the lane each time the agent's reply ends, marker or not", () => {
    const run = conflicted();

    expect(run.replyEnded({ seq: 5, marker: false, at: LATER })).toBe(true);

    expect(checkOf(run)).toStrictEqual({ seq: 4, lane: "docs", leaves: false });
    expect(run.variantRequest()).toMatchObject({
      start: "c0",
      report: CONFLICT,
    });

    const other = conflicted();

    expect(
      other.advance({ fromSeq: 5, nextSessionId: "s-x", at: LATER }),
    ).toBeNull();
    expect(checkOf(other)).toStrictEqual({
      seq: 4,
      lane: "docs",
      leaves: false,
    });
  });

  it("ends the resolve child and goes on once the check finds no marker", () => {
    const run = conflicted();
    run.replyEnded({ seq: 5, marker: false, at: LATER });

    const gone = merged(run, { report: RESOLVED });

    expect(gone).toMatchObject({ kind: "next", step: { stepId: "ship" } });
    expect(run.stepAt(5)?.status).toBe("success");
    expect(run.stepAt(4)?.status).toBe("success");
    expect(run.stepAt(4)?.merge).toStrictEqual(RESOLVED);
  });

  it("holds the resolve child when markers remain, with no request until the human acts", () => {
    const run = heldOnMarkers();

    expect(run.stepAt(5)?.isHeld()).toBe(true);
    expect(run.stepAt(5)?.merge?.failure).toBe("markers");
    expect(run.stepAt(4)?.status).toBe("waiting");
    expect(run.status).toBe("waiting");
    expect(run.variantRequest()).toBeNull();
  });

  it("holds the resolve child when its session fails", () => {
    const run = conflicted();

    expect(run.resolveFailed({ seq: 5, at: LATER })).toBe(true);

    expect(run.stepAt(5)?.isHeld()).toBe(true);
    expect(run.stepAt(5)?.merge?.failure).toBe("agent");
    expect(run.status).toBe("waiting");
    expect(run.resolveFailed({ seq: 5, at: LATER })).toBe(false);
  });

  it("leaves the held lane out on request, then goes on with what merged", () => {
    const run = heldOnMarkers();

    expect(run.leaveLaneOut({ seq: 4, lane: "web", at: LATER })).toBe(false);
    expect(run.leaveLaneOut({ seq: 4, lane: "docs", at: LATER })).toBe(true);

    expect(run.stepAt(5)?.status).toBe("canceled");
    expect(checkOf(run)).toStrictEqual({ seq: 4, lane: "docs", leaves: true });
    expect(run.status).toBe("running");

    const gone = merged(run, { report: LEFT_OUT });

    expect(gone).toMatchObject({ kind: "next", step: { stepId: "ship" } });
    expect(run.stepAt(4)?.merge).toStrictEqual(LEFT_OUT);
  });

  it("lets the human resolve in the held session, then checks again on Next step", () => {
    const run = heldOnMarkers();

    expect(run.workStarted({ seq: 5, at: LATER })).toBe(true);
    expect(run.stepAt(5)?.status).toBe("running");
    expect(run.stepAt(5)?.merge?.failure).toBeNull();
    expect(run.variantRequest()).toBeNull();

    run.advance({ fromSeq: 5, nextSessionId: "s-x", at: LATER });

    expect(checkOf(run)).toStrictEqual({ seq: 4, lane: "docs", leaves: false });
    expect(merged(run, { report: RESOLVED })).toMatchObject({
      kind: "next",
      step: { stepId: "ship" },
    });
  });

  it("opens a review child after a clean merge with resolve: always, and goes on when it ends", () => {
    const run = lanesEnded(["success", "success", "success"], true);

    const gone = merged(run, { report: MERGED });

    expect(gone).toMatchObject({
      kind: "next",
      step: { seq: 5, parentSeq: 4 },
    });
    expect(run.resolvesAt(5)).toStrictEqual({ kind: "review" });
    expect(run.stepAt(4)?.status).toBe("running");

    const next = run.advance({ fromSeq: 5, nextSessionId: "s-x", at: LATER });

    expect(next?.stepId).toBe("ship");
    expect(run.stepAt(5)?.status).toBe("success");
    expect(run.stepAt(4)?.status).toBe("success");
  });

  it("reviews after the agent resolved a conflict with resolve: always", () => {
    const run = lanesEnded(["success", "success", "success"], true);
    merged(run, { report: CONFLICT });
    run.replyEnded({ seq: 5, marker: false, at: LATER });

    const gone = merged(run, { report: RESOLVED });

    expect(gone).toMatchObject({
      kind: "next",
      step: { seq: 6, parentSeq: 4 },
    });
    expect(run.resolvesAt(6)).toStrictEqual({ kind: "review" });
  });

  it("resolves two conflicting lanes one after the other", () => {
    const run = lanesEnded();
    merged(run, {
      report: {
        checked: [
          { lane: "api", outcome: "merged", conflict: null },
          {
            lane: "web",
            outcome: "conflict",
            paths: ["src/app.ts"],
            hunks: 2,
            before: "c7",
          },
        ],
        commit: null,
        failure: null,
      },
    });
    run.replyEnded({ seq: 5, marker: false, at: LATER });

    const second = merged(run, {
      report: {
        checked: [
          { lane: "api", outcome: "merged", conflict: null },
          {
            lane: "web",
            outcome: "merged",
            conflict: { paths: ["src/app.ts"], hunks: 2 },
          },
          { ...DOCS_CONFLICT, paths: [...DOCS_CONFLICT.paths] },
        ],
        commit: null,
        failure: null,
      },
    });

    expect(second).toMatchObject({
      kind: "next",
      step: { seq: 6, parentSeq: 4 },
    });
    expect(run.stepAt(5)?.status).toBe("success");
    expect(run.resolvesAt(6)).toMatchObject({ kind: "resolve", lane: "docs" });
  });

  it("fails the step when git fails, and goes on below it on Skip", () => {
    const run = lanesEnded();

    merged(run, {
      report: { checked: [], commit: null, failure: "git" },
    });

    expect(run.stepAt(4)?.failure).toBe(
      "Git could not merge the lanes, so the merge wrote nothing.",
    );

    const gone = run.skip({ seq: 4, nextSessionId: null, at: LATER });

    expect(gone?.kind).toBe("next");
    expect(run.stepAt(4)?.status).toBe("canceled");
    expect(run.currentStep()?.stepId).toBe("ship");
  });

  it("leaves out a lane that failed when its step is skipped, and merges the others", () => {
    const run = lanesEnded(["failed", "success", "success"]);

    expect(run.status).toBe("waiting");

    run.skip({ seq: 0, nextSessionId: null, at: LATER });

    expect(run.currentStep()?.stepId).toBe("merge");
    expect(lanesOf(run)).toEqual([
      ["api", false],
      ["web", true],
      ["docs", true],
    ]);
  });
});
