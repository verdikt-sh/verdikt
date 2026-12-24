import type { StepsOfRun, TaskRunStep } from "@repo/sdk";

import { useFlowRunStep, useStepsOfRuns } from "~/api/flow.queries";
import { type FlowGraph, flowGraph } from "~/lib/flow-graph";
import { lanesOf } from "~/lib/lanes";
import { childrenOf, nodesOf, type SubFlowSteps } from "~/lib/sub-flow-graph";

type RunAt = { runId: string; seq: number };

type RunGraph = {
  graph: FlowGraph;
  subFlows: ReadonlyMap<string, SubFlowSteps>;
};

function conflictingLanesOf(steps: StepsOfRun): Set<string> {
  return new Set(
    steps.steps.flatMap(({ stepRuns }) =>
      stepRuns.flatMap(({ merge }) =>
        (merge?.lanes ?? [])
          .filter(({ outcome }) => outcome === "conflict")
          .map(({ lane }) => lane),
      ),
    ),
  );
}

function useSubFlows(
  run: RunAt,
  runSteps: readonly TaskRunStep[],
): ReadonlyMap<string, SubFlowSteps> {
  const { step } = useFlowRunStep({ runId: run.runId, seq: run.seq });
  const children = [...childrenOf(runSteps, step?.run.steps ?? null)];
  const reads = useStepsOfRuns(children.map(([, sub]) => sub.runId));
  return new Map(
    children.flatMap(([stepId, sub], at) => {
      const steps = reads[at] ?? null;
      return steps === null ? [] : [[stepId, { sub, steps }] as const];
    }),
  );
}

export function useRunGraph({
  run,
  steps,
  runSteps,
}: {
  run: RunAt;
  steps: StepsOfRun;
  runSteps: readonly TaskRunStep[];
}): RunGraph {
  const conflicting = conflictingLanesOf(steps);
  const subFlows = useSubFlows(run, runSteps);
  const graph = flowGraph(
    steps.steps.map((step) => ({
      ...step,
      lanes: lanesOf(step),
      conflicts: lanesOf({
        ...step,
        stepRuns: step.stepRuns.filter(
          ({ item }) => item !== null && conflicting.has(item.label),
        ),
      }).map(({ worktree }) => worktree),
    })),
    new Map(
      [...subFlows].map(([stepId, subFlow]) => [
        stepId,
        nodesOf({ id: stepId }, subFlow),
      ]),
    ),
  );
  return { graph, subFlows };
}
