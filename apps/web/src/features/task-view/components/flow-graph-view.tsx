import type { StepsOfRun, TaskRunStep } from "@repo/sdk";

import {
  FlowGraphCanvas,
  type RunAt,
} from "~/features/task-view/components/flow-graph-canvas";
import { FlowNodePanel } from "~/features/task-view/components/flow-node-panel";
import { useRunGraph } from "~/hooks/use-run-graph";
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
  const { graph, subFlows } = useRunGraph({ run, steps, runSteps });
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
