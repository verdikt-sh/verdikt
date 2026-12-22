import type { StepsOfRun } from "@repo/sdk";

import {
  FlowGraphCanvas,
  type RunAt,
} from "~/features/task-view/components/flow-graph-canvas";
import { FlowNodePanel } from "~/features/task-view/components/flow-node-panel";
import { flowGraph } from "~/lib/flow-graph";
import { lanesOf } from "~/lib/lanes";
import { stepOutputsOf } from "~/lib/output-chips";
import type { StepLine } from "~/lib/step-runs";

type FlowGraphViewProps = {
  taskId: string;
  run: RunAt;
  steps: StepsOfRun;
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

export function FlowGraphView({
  taskId,
  run,
  steps,
  lines,
  current,
  now,
  focusOnShow,
  picked: pickedId,
  onPick,
}: FlowGraphViewProps) {
  const conflicting = conflictingLanesOf(steps);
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
  );
  const pickedAt = lines.findIndex(({ id }) => id === pickedId);
  const picked = lines[pickedAt === -1 ? (current ?? 0) : pickedAt] ?? null;
  const pickedStep = picked === null ? undefined : steps.steps[picked.index];
  return (
    <div className="flex flex-col border-t md:flex-row">
      <FlowGraphCanvas
        graph={graph}
        nodes={{
          taskId,
          run,
          steps: steps.steps,
          lines,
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
