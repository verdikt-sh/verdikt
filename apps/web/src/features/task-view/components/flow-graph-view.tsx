import type { StepsOfRun, TaskRunStep } from "@repo/sdk";

import { useFlowRunStep, useStepsOfRuns } from "~/api/flow.queries";
import {
  FlowGraphCanvas,
  type RunAt,
} from "~/features/task-view/components/flow-graph-canvas";
import { FlowNodePanel } from "~/features/task-view/components/flow-node-panel";
import {
  childrenOf,
  nodesOf,
  type SubFlowSteps,
} from "~/features/task-view/lib/sub-flow-graph";
import { flowGraph } from "~/lib/flow-graph";
import { lanesOf } from "~/lib/lanes";
import { stepOutputsOf } from "~/lib/output-chips";
import type { StepLine } from "~/lib/step-runs";

type FlowGraphViewProps = {
  taskId: string;
  run: RunAt;
  steps: StepsOfRun;
  runSteps: readonly TaskRunStep[];
  lines: readonly StepLine[];
  current: number | null;
  now: Date;
  focusOnShow: boolean;
  picked: string | null;
  onPick: (step: string) => void;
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

export function FlowGraphView({
  taskId,
  run,
  steps,
  runSteps,
  lines,
  current,
  now,
  focusOnShow,
  picked: pickedId,
  onPick,
}: FlowGraphViewProps) {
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
  const pickedAt = lines.findIndex(({ id }) => id === pickedId);
  const picked = lines[pickedAt === -1 ? (current ?? 0) : pickedAt] ?? null;
  const pickedStep = picked === null ? undefined : steps.steps[picked.index];
  return (
    <div className="flex flex-col border-t @2xl:flex-row">
      <FlowGraphCanvas
        graph={graph}
        nodes={{
          taskId,
          run,
          steps: steps.steps,
          lines,
          subFlows,
          current,
          picked: picked?.id ?? null,
          onPick,
          focusOnShow,
        }}
      />
      {picked !== null && (
        <FlowNodePanel
          taskId={taskId}
          line={picked}
          outputs={
            pickedStep === undefined
              ? []
              : stepOutputsOf({
                  runId: run.runId,
                  step: pickedStep,
                  stepIndex: picked.index,
                })
          }
          now={now}
        />
      )}
    </div>
  );
}
