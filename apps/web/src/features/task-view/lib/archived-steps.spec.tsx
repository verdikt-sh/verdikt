import type { StepWithRuns, SubFlowRun, TaskCost } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  archivedStepRows,
  keptOfRun,
  spentMs,
  subStepRows,
} from "~/features/task-view/lib/archived-steps";
import { stepLines } from "~/lib/step-runs";

const MINUTE = 60_000;

const NOTHING_KEPT = keptOfRun(new Map(), { scripts: [], toolSteps: [] });

type Reads = { kept: typeof NOTHING_KEPT; cost: TaskCost | null };

function usd(amount: number) {
  return { usd: amount, notKnown: [] };
}

function played(from: number, to: number | null) {
  return {
    startedAt: new Date(from * MINUTE).toISOString(),
    endedAt: to === null ? null : new Date(to * MINUTE).toISOString(),
  };
}

describe("spentMs", () => {
  it("adds up the rounds of a step, without the time between them", () => {
    expect(spentMs([played(0, 2), played(10, 13)])).toBe(5 * MINUTE);
  });

  it("counts once what ran at the same time", () => {
    expect(spentMs([played(0, 4), played(1, 3), played(2, 6)])).toBe(
      6 * MINUTE,
    );
  });

  it("knows nothing of what never ended", () => {
    expect(spentMs([played(0, null)])).toBeNull();
    expect(spentMs([])).toBeNull();
  });
});

type StepRun = StepWithRuns["stepRuns"][number];

function stepRun(overrides: Partial<StepRun>): StepRun {
  return {
    seq: 0,
    stepId: "write",
    round: 0,
    looped: false,
    status: "success",
    target: { kind: "step", runId: "run", seq: 0 },
    earlierSessionIds: [],
    item: null,
    kept: false,
    variants: null,
    keepFailure: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    agent: null,
    workflow: null,
    outputs: [],
    answer: null,
    startedAt: "2026-11-12T10:00:00.000Z",
    endedAt: "2026-11-12T10:00:41.000Z",
    attempts: [],
    ...overrides,
  };
}

function rowsOf(
  overrides: Partial<StepWithRuns>,
  { kept = NOTHING_KEPT, cost = null }: Partial<Reads> = {},
) {
  const step: StepWithRuns = {
    id: "write",
    kind: "skill",
    does: "",
    next: [],
    status: "success",
    session: "new",
    max: null,
    stepRuns: [],
    agent: null,
    ...overrides,
  };
  const [line] = stepLines({
    run: {
      startedAt: "2026-11-12T10:00:00.000Z",
      source: null,
      inputs: [],
      steps: [step],
    },
    scripts: [],
    runSteps: [],
  });
  if (line === undefined) throw new Error("the step has no line");
  return archivedStepRows({
    step,
    line,
    kept,
    spent: { runId: "run", cost },
  });
}

describe("archivedStepRows", () => {
  it("gives a step the amount of all its rounds, and each round its own", () => {
    const place = { runId: "run", attempt: 0 };
    const cost: TaskCost = {
      total: usd(3),
      runs: [],
      steps: [
        { ...place, seq: 0, amount: usd(1) },
        { ...place, seq: 1, amount: usd(2) },
      ],
      sessions: [],
    };

    const rows = rowsOf(
      { stepRuns: [stepRun({ seq: 0 }), stepRun({ seq: 1, round: 1 })] },
      { cost },
    );

    expect(rows.map(({ amount }) => amount?.usd)).toEqual([3, 1, 2]);
  });

  it("does not call lost the rounds of an approval, which keep no log", () => {
    const rows = rowsOf({
      kind: "ask",
      session: null,
      stepRuns: [stepRun({ seq: 0 }), stepRun({ seq: 1, round: 1 })],
    });

    expect(rows.length).toBeGreaterThan(1);
    expect(rows.some(({ lost }) => lost !== null)).toBe(false);
  });

  it("calls lost a script whose log is gone", () => {
    const [row] = rowsOf({
      kind: "script",
      session: null,
      stepRuns: [stepRun({})],
    });

    expect(row).toMatchObject({ lost: "not-here", opens: null });
  });

  it("opens a tool step whose run is kept, and calls lost one whose run is gone", () => {
    const tool = {
      kind: "tool",
      session: null,
      stepRuns: [
        stepRun({ seq: 3, target: { kind: "step", runId: "run", seq: 3 } }),
      ],
    } satisfies Partial<StepWithRuns>;
    const kept = keptOfRun(new Map(), { scripts: [], toolSteps: [3] });

    expect(rowsOf(tool, { kept })[0]).toMatchObject({
      lost: null,
      opens: { target: { kind: "step", seq: 3 } },
    });
    expect(rowsOf(tool)[0]).toMatchObject({ lost: "not-here", opens: null });
  });

  it.each([
    { place: "here", opens: true, lost: null },
    { place: "on-server", opens: true, lost: null },
    { place: "asking", opens: false, lost: null },
    { place: "pruned", opens: false, lost: "pruned" },
  ] as const)(
    "opens a session by where its conversation is: $place",
    ({ place, opens, lost }) => {
      const target = { kind: "session", sessionId: "one" } as const;

      const [row] = rowsOf(
        { stepRuns: [stepRun({ target })] },
        {
          kept: keptOfRun(new Map([["one", place]]), {
            scripts: [],
            toolSteps: [],
          }),
        },
      );

      expect(row).toMatchObject({
        opens: opens ? { target, attempt: null } : null,
        lost,
      });
    },
  );

  it("lists the session of a variant of an earlier round", () => {
    const variants: StepRun["variants"] = [];
    const rows = rowsOf({
      stepRuns: [
        stepRun({
          variants,
          target: { kind: "session", sessionId: "first" },
        }),
        stepRun({
          seq: 1,
          round: 1,
          variants,
          target: { kind: "session", sessionId: "last" },
        }),
      ],
    });

    expect(rows.map(({ key }) => key)).toEqual([
      "write",
      "write/session/first",
    ]);
  });
});

describe("subStepRows", () => {
  it("lists the earlier sessions of a sub-step under it", () => {
    const sub: SubFlowRun = {
      runId: "sub",
      flowName: "review",
      status: "success",
      stop: null,
      paused: false,
      stepIndex: 0,
      stepCount: 1,
      steps: [
        (({
          outputs: _outputs,
          answer: _answer,
          startedAt: _startedAt,
          endedAt: _endedAt,
          attempts: _attempts,
          ...ran
        }) => ran)(
          stepRun({
            target: { kind: "session", sessionId: "last" },
            earlierSessionIds: ["first"],
          }),
        ),
      ],
    };

    expect(subStepRows(sub, { kept: NOTHING_KEPT, cost: null })).toMatchObject([
      { key: "sub/0", lost: "not-here" },
      { key: "sub/0/first", lost: "not-here", state: "Earlier session" },
    ]);
  });
});
