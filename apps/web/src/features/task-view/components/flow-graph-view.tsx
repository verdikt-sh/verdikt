import type { StepsOfRun } from "@repo/sdk";

import { FlowGraphCanvas } from "~/features/task-view/components/flow-graph-canvas";
import { FlowNodePanel } from "~/features/task-view/components/flow-node-panel";
import { flowGraph } from "~/features/task-view/lib/flow-graph";
import type { StepLine } from "~/lib/step-runs";

type FlowGraphViewProps = {
  taskId: string;
  steps: StepsOfRun;
  lines: readonly StepLine[];
  current: number | null;
  now: Date;
  focusOnShow: boolean;
  picked: string | null;
  onPick: (step: string) => void;
};

export function FlowGraphView({
  taskId,
  steps,
  lines,
  current,
  now,
  focusOnShow,
  picked: pickedId,
  onPick,
}: FlowGraphViewProps) {
  const graph = flowGraph(steps.steps);
  const pickedAt = lines.findIndex(({ id }) => id === pickedId);
  const picked = lines[pickedAt === -1 ? (current ?? 0) : pickedAt] ?? null;
  return (
    <div className="flex flex-col border-t md:flex-row">
      <FlowGraphCanvas
        graph={graph}
        nodes={{
          taskId,
          steps: steps.steps,
          lines,
          current,
          picked: picked?.id ?? null,
          onPick,
          focusOnShow,
        }}
      />
      {picked !== null && (
        <FlowNodePanel taskId={taskId} line={picked} now={now} />
      )}
    </div>
  );
}
