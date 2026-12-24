import type {
  FlowRunStep,
  StepsOfRun,
  StepWithRuns,
  SubFlowRun,
  TaskRunStep,
} from "@repo/sdk";
import { expect, it } from "vitest";

import { childrenOf, nodesOf } from "~/features/task-view/lib/sub-flow-graph";

function child(runId: string): SubFlowRun {
  return {
    runId,
    flowName: "final",
    status: "success",
    stop: null,
    paused: false,
    stepIndex: 1,
    stepCount: 2,
    steps: [],
  };
}

function played(
  { seq, stepId }: { seq: number; stepId: string },
  more: Partial<TaskRunStep> = {},
): TaskRunStep {
  return {
    seq,
    stepId,
    round: 0,
    looped: false,
    earlierSessionIds: [],
    status: "success",
    target: { kind: "step", runId: "parent", seq },
    item: null,
    kept: false,
    agent: null,
    workflow: null,
    sub: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    variants: null,
    keepFailure: null,
    ...more,
  };
}

function stepOf(id: string, to: string | null): StepWithRuns {
  return {
    id,
    kind: "skill",
    does: id,
    next: [{ answer: null, to, taken: true }],
    status: "success",
    session: null,
    max: null,
    stepRuns: [],
    agent: null,
  };
}

function flowStep(id: string, foreach: boolean): FlowRunStep {
  return {
    kind: "flow",
    id,
    flow: "final",
    foreach,
    transition: "goes-on",
    outputs: {},
    status: "success",
    round: 0,
  };
}

const frozen: StepsOfRun = {
  startedAt: "2026-12-21T10:00:00.000Z",
  source: null,
  steps: [stepOf("check", "tell"), stepOf("tell", null)],
};

it("takes the last child of each flow: step, and none of a step that played no child", () => {
  const children = childrenOf(
    [
      played({ seq: 0, stepId: "plan" }),
      played({ seq: 1, stepId: "final" }, { sub: child("first") }),
      played(
        { seq: 2, stepId: "final" },
        { round: 1, looped: true, sub: child("second") },
      ),
    ],
    [flowStep("final", false)],
  );

  expect([...children]).toEqual([["final", child("second")]]);
});

it("keeps a flow: step with a foreach: as a single node", () => {
  const children = childrenOf(
    [played({ seq: 1, stepId: "try" }, { sub: child("careful") })],
    [flowStep("try", true)],
  );

  expect(children.size).toBe(0);
});

it("frames no flow: step until the run's steps are read", () => {
  const children = childrenOf(
    [played({ seq: 1, stepId: "final" }, { sub: child("first") })],
    null,
  );

  expect(children.size).toBe(0);
});

it("frames a flow: step with the frozen steps of its child and their edges", () => {
  const frame = nodesOf(stepOf("final", null), {
    sub: child("child"),
    steps: frozen,
  });

  expect(frame).toEqual({
    label: "final · /final",
    steps: [
      { id: "check", next: [{ answer: null, to: "tell", taken: true }] },
      { id: "tell", next: [{ answer: null, to: null, taken: true }] },
    ],
  });
});
