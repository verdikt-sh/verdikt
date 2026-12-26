import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import {
  FlowStepEndedWellException,
  FlowStepInConflictException,
} from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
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

function launched(always = false, items = "api\nweb\ndocs"): FlowRunAggregate {
  const snapshot: FlowSnapshot = {
    name: "parts",
    argument: "",
    argumentSecret: false,
    inputs: [],
    steps: [
      { ...PARTS, foreach: items } as SnapshotStep,
      { ...MERGE, resolve: { ...MERGE.resolve, always } },
      SHIP,
    ],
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

function attemptOf(run: FlowRunAggregate): string | null {
  const request = run.variantRequest();
  return request?.kind === "merging" || request?.kind === "checking"
    ? request.attempt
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

  it("keeps the lane of an interrupted resolve session when it is retried, in the same step run and a new session", () => {
    const run = conflicted();
    run.interrupt(LATER);
    const target = run.resolvesAt(5);

    expect(
      run.rerun({ seq: 5, sessionId: "s-again", at: LATER }),
    ).toMatchObject({ seq: 5, sessionId: "s-again", status: "running" });

    expect(run.resolvesAt(5)).toStrictEqual(target);
    expect(run.stepAt(4)?.status).toBe("running");
    run.replyEnded({ seq: 5, marker: true, at: LATER });
    expect(checkOf(run)).toStrictEqual({ seq: 4, lane: "docs", leaves: false });
  });

  it.each([{ leaves: false }, { leaves: true }])(
    "asks git again on Retry when it failed on the lane of a resolve session: $leaves",
    ({ leaves }) => {
      const run = leaves ? heldOnMarkers() : conflicted();
      if (leaves) {
        run.leaveLaneOut({ seq: 4, lane: "docs", at: LATER });
      } else {
        run.replyEnded({ seq: 5, marker: false, at: LATER });
      }
      merged(run, { report: { checked: [], commit: null, failure: "git" } });
      expect(run.status).toBe("waiting");
      expect(run.stepAt(4)?.failure).not.toBeNull();

      run.rerun({ seq: 5, sessionId: "s-again", at: LATER });

      expect(run.stepAt(4)?.failure).toBeNull();
      expect(run.stepAt(5)?.sessionId).toBe("s-next");
      expect(checkOf(run)).toStrictEqual({ seq: 4, lane: "docs", leaves });
      expect(run.variantRequest()).toMatchObject({
        report: { checked: CONFLICT.checked, failure: null },
      });
    },
  );

  it("goes on past the merge when the lanes could not be named and their step is skipped", () => {
    const run = launched(false, "api\napi");
    expect(run.status).toBe("waiting");

    run.skip({ seq: 0, nextSessionId: null, at: LATER });

    expect(run.stepAt(1)).toMatchObject({ stepId: "merge", status: "success" });
    expect(run.currentStep()).toMatchObject({
      stepId: "ship",
      status: "running",
    });
  });

  const AGAIN = new Date("2026-12-01T10:06:00.000Z");

  it("tells a merge asked again on Retry from the same one sent again", () => {
    const run = lanesEnded();
    expect(attemptOf(run)).toBeNull();
    merged(run, { report: { checked: [], commit: null, failure: "git" } });

    run.rerun({ seq: 4, sessionId: null, at: AGAIN });

    expect(attemptOf(run)).toBe("1-0");
  });

  it.each([
    { how: "retry", attempt: "1-0" },
    { how: "prompt", attempt: "0-1" },
  ])(
    "checks the files from where they are now after a check that failed, on a $how",
    ({ how, attempt }) => {
      const run = conflicted();
      run.replyEnded({ seq: 5, marker: false, at: LATER });
      expect(attemptOf(run)).toBeNull();
      merged(run, { report: { checked: [], commit: null, failure: "git" } });

      if (how === "retry") {
        run.rerun({ seq: 5, sessionId: null, at: AGAIN });
      } else {
        run.workStarted({ seq: 5, at: AGAIN });
        run.replyEnded({ seq: 5, marker: false, at: AGAIN });
      }

      expect(attemptOf(run)).toBe(attempt);
    },
  );

  it("still leaves the lane out when a prompt lands in its resolve session", () => {
    const run = heldOnMarkers();
    run.leaveLaneOut({ seq: 4, lane: "docs", at: LATER });

    expect(run.workStarted({ seq: 5, at: LATER })).toBe(false);

    expect(merged(run, { report: LEFT_OUT })).toMatchObject({
      kind: "next",
      step: { stepId: "ship" },
    });
  });

  it("does not play a resolve session again once its lane merged, on a paused run", () => {
    const run = conflicted();
    run.pause(LATER);
    run.replyEnded({ seq: 5, marker: false, at: LATER });
    merged(run, { report: RESOLVED });
    expect(run.path().stop()).toEqual({ kind: "paused" });

    expect(() =>
      run.rerun({ seq: 5, sessionId: "s-again", at: LATER }),
    ).toThrow(FlowStepEndedWellException);
  });

  it("keeps a merged lane merged when the review session after it cannot be created", () => {
    const run = lanesEnded(["success", "success", "success"], true);
    merged(run, { report: CONFLICT });
    run.replyEnded({ seq: 5, marker: false, at: LATER });
    merged(run, { report: RESOLVED });

    expect(run.sessionNotCreated(6, LATER)).toBe(true);

    expect(run.stepAt(5)?.status).toBe("success");
    expect(run.stepAt(6)).toMatchObject({
      status: "interrupted",
      sessionId: null,
    });
    expect(run.variantRequest()).toBeNull();
  });

  it("fails a resolve step whose session cannot be created, and Retry gives it one", () => {
    const run = conflicted();

    expect(run.startFailed({ seq: 5, reason: "No session.", at: LATER })).toBe(
      true,
    );

    expect(run.path().stop()).toEqual({ kind: "failed" });
    expect(run.stepAt(5)).toMatchObject({
      status: "failed",
      sessionId: null,
      failure: "No session.",
    });

    run.rerun({ seq: 5, sessionId: "s-again", at: AGAIN });

    expect(run.status).toBe("running");
    expect(run.stepAt(4)?.status).toBe("running");
    expect(run.stepAt(5)).toMatchObject({
      status: "running",
      sessionId: "s-again",
      failure: null,
    });
  });

  it("does not open a merged lane again on a prompt in its session, on a paused run", () => {
    const run = conflicted();
    run.pause(LATER);
    run.replyEnded({ seq: 5, marker: false, at: LATER });
    merged(run, { report: RESOLVED });

    expect(run.workStarted({ seq: 5, at: LATER })).toBe(false);

    expect(run.stepAt(4)?.status).toBe("success");
  });
});

const GIT_FAILED: MergeReport = { checked: [], commit: null, failure: "git" };

function interruptedSession(): FlowRunAggregate {
  const run = conflicted();
  run.interrupt(LATER);
  return run;
}

function withNoSession(): FlowRunAggregate {
  const run = conflicted();
  run.sessionNotCreated(5, LATER);
  return run;
}

function notStarted(): FlowRunAggregate {
  const run = conflicted();
  run.startFailed({ seq: 5, reason: "No session.", at: LATER });
  return run;
}

function heldOnAgent(): FlowRunAggregate {
  const run = conflicted();
  run.resolveFailed({ seq: 5, at: LATER });
  return run;
}

function checkFailed(): FlowRunAggregate {
  const run = conflicted();
  run.replyEnded({ seq: 5, marker: false, at: LATER });
  merged(run, { report: GIT_FAILED });
  return run;
}

function leaving(): FlowRunAggregate {
  const run = heldOnMarkers();
  run.leaveLaneOut({ seq: 4, lane: "docs", at: LATER });
  return run;
}

function leaveFailed(): FlowRunAggregate {
  const run = leaving();
  merged(run, { report: GIT_FAILED });
  return run;
}

function pausedOn(made: () => FlowRunAggregate): () => FlowRunAggregate {
  return () => {
    const run = made();
    run.pause(LATER);
    return run;
  };
}

const STOPPED_ON_A_CONFLICT: [string, () => FlowRunAggregate][] = [
  ["held on markers", heldOnMarkers],
  ["held on an agent that failed", heldOnAgent],
  ["interrupted by a restart of the app", interruptedSession],
  ["interrupted before its session was created", withNoSession],
  ["whose session could not start", notStarted],
  ["whose check git failed on", checkFailed],
];

describe("FlowRunAggregate, a lane in conflict nobody resolved", () => {
  it.each([
    ...STOPPED_ON_A_CONFLICT,
    ["under way", conflicted] as const,
    ["being left out", leaving] as const,
    ["whose Leave out git failed on", leaveFailed] as const,
    ["interrupted on a paused run", pausedOn(interruptedSession)] as const,
  ])("refuses Skip on a resolve session %s", (_, made) => {
    const run = made();
    const { status } = run;

    for (const seq of [4, 5]) {
      for (const to of [null, "ship"]) {
        expect(() =>
          run.skip({ seq, to, nextSessionId: null, at: LATER }),
        ).toThrow(FlowStepInConflictException);
      }
      expect(run.skipTargetsAt(seq)).toBeNull();
    }

    expect(run.status).toBe(status);
    expect(run.currentStep()?.seq).toBe(5);
    expect(run.stepAt(4)?.skippedAt).toBeNull();
    expect(run.unresolvedConflict()).toMatchObject({ seq: 4, lane: "docs" });
  });

  it.each(STOPPED_ON_A_CONFLICT)(
    "leaves the lane out of a resolve session %s, then goes on",
    (_, made) => {
      const run = made();
      expect(run.unresolvedConflict()?.leavable).toBe(true);

      expect(run.leaveLaneOut({ seq: 4, lane: "docs", at: LATER })).toBe(true);

      expect(run.status).toBe("running");
      expect(run.unresolvedConflict()?.leavable).toBe(false);
      expect(checkOf(run)).toStrictEqual({
        seq: 4,
        lane: "docs",
        leaves: true,
      });
      expect(merged(run, { report: LEFT_OUT })).toMatchObject({
        kind: "next",
        step: { stepId: "ship" },
      });
      expect(run.unresolvedConflict()).toBeNull();
    },
  );

  it("leaves the lane out from the files as they are now when git failed on the check before", () => {
    const run = checkFailed();
    const before = attemptOf(run);

    run.leaveLaneOut({ seq: 4, lane: "docs", at: LATER });

    expect(attemptOf(run)).not.toBe(before);
    expect(run.stepAt(4)).toMatchObject({ status: "running", failure: null });
  });

  it("goes on resolving in the same session on Continue, then merges the lane", () => {
    const run = interruptedSession();

    expect(run.continues({ seq: 5, at: LATER })).toMatchObject([{ seq: 5 }]);

    expect(run.status).toBe("running");
    expect(run.stepAt(4)?.status).toBe("running");
    expect(run.unresolvedConflict()).toMatchObject({ leavable: false });
    run.replyEnded({ seq: 5, marker: false, at: LATER });
    expect(merged(run, { report: RESOLVED })).toMatchObject({
      kind: "next",
      step: { stepId: "ship" },
    });
    expect(run.unresolvedConflict()).toBeNull();
  });

  it("does not leave a lane out while its session works, nor twice", () => {
    for (const run of [conflicted(), leaving(), leaveFailed()]) {
      expect(run.unresolvedConflict()?.leavable).toBe(false);
      expect(run.leaveLaneOut({ seq: 4, lane: "docs", at: LATER })).toBe(false);
    }
  });

  it.each([
    ["interrupted by a restart of the app", interruptedSession],
    ["whose session could not start", notStarted],
  ])(
    "plays a resolve session %s again on a Retry asked of its merge step",
    (_, made) => {
      const run = made();

      expect(
        run.rerun({ seq: 4, sessionId: "s-again", at: LATER }),
      ).toMatchObject({ seq: 5, sessionId: "s-again", status: "running" });
    },
  );

  it("shows the merge step the stop of its resolve session", () => {
    expect(notStarted().stopAt(4)).toStrictEqual({ kind: "failed" });
  });

  it("still stops on a conflict", () => {
    for (const [, made] of STOPPED_ON_A_CONFLICT) {
      const run = made();

      expect(run.cancel(LATER)).toBe(true);
      expect(run.unresolvedConflict()).toBeNull();
      expect(run.skip({ seq: 5, nextSessionId: null, at: LATER })).toBeNull();
    }
  });

  it("skips a merge whose documents could not be brought back, its conflict resolved", () => {
    const run = conflicted();
    run.replyEnded({ seq: 5, marker: false, at: LATER });
    merged(run, { report: { ...RESOLVED, failure: "documents" } });

    expect(run.unresolvedConflict()).toBeNull();
    expect(run.skip({ seq: 5, nextSessionId: null, at: LATER })).toMatchObject({
      kind: "next",
      step: { stepId: "ship" },
    });
  });

  it("refuses Skip on a first merge git failed on while it wrote a conflict, and Retry merges again", () => {
    const run = lanesEnded();
    merged(run, { report: { ...CONFLICT, failure: "git" } });

    expect(run.unresolvedConflict()).toStrictEqual({
      seq: 4,
      lane: "docs",
      leavable: false,
    });
    expect(() => run.skip({ seq: 4, nextSessionId: null, at: LATER })).toThrow(
      FlowStepInConflictException,
    );
    run.rerun({ seq: 4, sessionId: null, at: LATER });
    expect(run.variantPhase()).toStrictEqual({ kind: "merging", seq: 4 });

    merged(run, { report: GIT_FAILED });

    expect(() => run.skip({ seq: 4, nextSessionId: null, at: LATER })).toThrow(
      FlowStepInConflictException,
    );
    run.rerun({ seq: 4, sessionId: null, at: LATER });
    expect(merged(run, { report: MERGED })).toMatchObject({
      kind: "next",
      step: { stepId: "ship" },
    });
  });

  it("skips a merge git failed on again after it wrote every lane without its documents", () => {
    const run = heldOnMarkers();
    run.restart({ index: 1, args: null, nextSessionId: null, at: LATER });
    const seq = run.currentStep()?.seq ?? 0;
    merged(run, { report: { ...MERGED, failure: "documents" }, seq });
    run.rerun({ seq, sessionId: null, at: LATER });
    merged(run, { report: GIT_FAILED, seq });

    expect(run.unresolvedConflict()).toBeNull();
    expect(run.skip({ seq, nextSessionId: null, at: LATER })?.kind).toBe(
      "next",
    );
  });

  it("skips a merge that stopped on a conflict it wrote nowhere", () => {
    const run = lanesEnded();
    merged(run, { report: { ...CONFLICT, failure: "conflict" } });

    expect(run.skip({ seq: 4, nextSessionId: null, at: LATER })).toMatchObject({
      kind: "next",
      step: { stepId: "ship" },
    });
  });

  it("skips an interrupted review, whose lanes are all merged", () => {
    const run = lanesEnded(["success", "success", "success"], true);
    merged(run, { report: MERGED });
    run.interrupt(LATER);

    expect(run.skip({ seq: 5, nextSessionId: null, at: LATER })).toMatchObject({
      kind: "next",
      step: { stepId: "ship" },
    });
  });

  it("refuses Skip when a restarted merge failed before it wrote anything over the conflict of the round before", () => {
    const run = heldOnMarkers();
    run.restart({ index: 1, args: null, nextSessionId: null, at: LATER });
    const seq = run.currentStep()?.seq ?? 0;
    merged(run, { report: GIT_FAILED, seq });

    expect(run.unresolvedConflict()).toStrictEqual({
      seq,
      lane: "docs",
      leavable: false,
    });
    expect(() => run.skip({ seq, nextSessionId: null, at: LATER })).toThrow(
      FlowStepInConflictException,
    );
    expect(run.rerun({ seq, sessionId: null, at: LATER })?.seq).toBe(seq);
  });
});

describe("FlowRunAggregate, a conflict a run that is over left in the files", () => {
  const LEFT = {
    seq: 4,
    paths: ["docs/api.md"],
    lanes: ["api", "web", "docs"],
    playedSince: false,
  };

  it.each([...STOPPED_ON_A_CONFLICT, ["under way", conflicted] as const])(
    "says the conflict of a resolve session %s once the run is stopped, and not before",
    (_, made) => {
      const run = made();
      expect(run.leftConflicts()).toStrictEqual([]);

      run.cancel(LATER);

      expect(run.leftConflicts()).toStrictEqual([
        { ...LEFT, place: expect.objectContaining({ slug: "api" }) },
      ]);
    },
  );

  it("says the conflict git failed on while it wrote it", () => {
    const run = lanesEnded();
    merged(run, { report: { ...CONFLICT, failure: "git" } });
    run.cancel(LATER);

    expect(run.leftConflicts()).toMatchObject([LEFT]);
  });

  it("says no conflict that was resolved, left out or written nowhere", () => {
    const resolved = conflicted();
    resolved.replyEnded({ seq: 5, marker: false, at: LATER });
    merged(resolved, { report: RESOLVED });
    const leftOut = leaving();
    merged(leftOut, { report: LEFT_OUT });
    const nowhere = lanesEnded();
    merged(nowhere, { report: { ...CONFLICT, failure: "conflict" } });

    for (const run of [resolved, leftOut, nowhere]) {
      run.cancel(LATER);
      expect(run.leftConflicts()).toStrictEqual([]);
    }
  });

  it("keeps the conflict a merge wrote while the run was being stopped, the run still stopped", () => {
    const run = lanesEnded();
    run.cancel(LATER);

    expect(merged(run, { report: CONFLICT })).toStrictEqual({ kind: "held" });

    expect(run.status).toBe("canceled");
    expect(run.liveSeqs()).toEqual([]);
    expect(run.leftConflicts()).toMatchObject([LEFT]);
  });

  it("ignores a merge without conflict that ends once the run is stopped, and a conflict for another step", () => {
    const run = lanesEnded();
    run.cancel(LATER);

    expect(merged(run, { report: MERGED })).toStrictEqual({ kind: "ignored" });
    expect(merged(run, { report: GIT_FAILED })).toStrictEqual({
      kind: "ignored",
    });
    expect(merged(run, { report: CONFLICT, seq: 2 })).toStrictEqual({
      kind: "ignored",
    });
    expect(run.leftConflicts()).toStrictEqual([]);
  });

  it("says each merge a restart played again, the newest first", () => {
    const run = heldOnMarkers();
    run.restart({ index: 1, args: null, nextSessionId: null, at: LATER });
    const seq = run.currentStep()?.seq ?? 0;
    merged(run, { report: CONFLICT, seq });
    run.cancel(LATER);

    expect(run.leftConflicts()).toMatchObject([{ ...LEFT, seq }, LEFT]);
  });

  it("says when another step played since", () => {
    const run = heldOnMarkers();
    run.restart({ index: 0, args: null, nextSessionId: null, at: LATER });
    run.cancel(LATER);

    expect(run.leftConflicts()).toMatchObject([{ ...LEFT, playedSince: true }]);
  });
});
