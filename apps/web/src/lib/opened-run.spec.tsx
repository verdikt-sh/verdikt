import type { StepRun, StepWithRuns, TaskRunStep } from "@repo/sdk";
import { expect, it } from "vitest";

import { openedRunOf } from "~/lib/opened-run";

type Merge = NonNullable<TaskRunStep["merge"]>;

type Variants = NonNullable<StepRun["variants"]>;

const RESOLVING = {
  target: { kind: "session", sessionId: "s-resolve" },
  resolving: { does: "resolve", model: "sonnet", effort: "medium" },
} as const;

function stepRun(seq: number, over: Partial<StepRun> = {}): StepRun {
  return {
    agent: null,
    workflow: null,
    seq,
    stepId: "join",
    round: 0,
    looped: false,
    earlierSessionIds: [],
    attempts: [],
    kept: false,
    status: "success",
    target: { kind: "step", runId: "run-1", seq },
    item: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    variants: null,
    keepFailure: null,
    outputs: [],
    answer: null,
    startedAt: "2026-12-18T10:59:00.000Z",
    endedAt: null,
    ...over,
  };
}

function opened(
  status: StepWithRuns["status"],
  stepRuns: StepRun[],
): number | string | null {
  const target = openedRunOf({
    agent: null,
    id: "join",
    kind: "merge",
    does: "merge all",
    next: [],
    status,
    session: null,
    max: null,
    stepRuns,
  });
  return target?.kind === "session" ? target.sessionId : (target?.seq ?? null);
}

function merge(phase: Merge["phase"], failure: Merge["failure"]): Merge {
  return {
    phase,
    lanes: [],
    next: null,
    failure,
    resolve: { agent: null, model: "sonnet", effort: "medium", always: false },
    agent: null,
  };
}

function tried(seqs: number[], kept: number | null): Variants {
  return seqs.map((seq, index) => ({
    label: `v${String(index)}`,
    rank: index + 1,
    status: "success",
    kept: kept === null ? null : seq === kept ? "kept" : "not-kept",
    skill: null,
    model: null,
    dir: null,
    documents: null,
    seq,
    budget: null,
    budgetReached: false,
    failure: null,
    worktree: null,
  }));
}

it("opens a merge that waits at the merge, not at the session that resolves its conflicts", () => {
  expect(
    opened("failed", [
      stepRun(3, { status: "failed", merge: merge("held", "markers") }),
      stepRun(4, { status: "failed", ...RESOLVING }),
    ]),
  ).toBe(3);
});

it("opens a finished merge at the merge, whose page sums it up", () => {
  expect(
    opened("success", [
      stepRun(3, { merge: merge("done", null) }),
      stepRun(4, RESOLVING),
    ]),
  ).toBe(3);
});

it("opens the variant the last round kept, not the one an earlier round kept", () => {
  const first = tried([1, 2], 1);
  const second = tried([4, 5], 5);
  expect(
    opened("success", [
      stepRun(1, { variants: first }),
      stepRun(2, { variants: first }),
      stepRun(4, { round: 1, variants: second }),
      stepRun(5, { round: 1, variants: second }),
    ]),
  ).toBe(5);
});

it("opens the run that failed in the last round, though an earlier round kept a variant", () => {
  const first = tried([1, 2], 1);
  const second = tried([4, 5], null);
  expect(
    opened("failed", [
      stepRun(1, { variants: first }),
      stepRun(2, { variants: first }),
      stepRun(4, { round: 1, status: "failed", variants: second }),
      stepRun(5, { round: 1, variants: second }),
    ]),
  ).toBe(4);
});
