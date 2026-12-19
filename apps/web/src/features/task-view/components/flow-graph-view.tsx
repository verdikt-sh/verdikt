import type { StepsOfRun } from "@repo/sdk";
import { useState } from "react";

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
};

export function FlowGraphView({
  taskId,
  steps,
  lines,
  current,
  now,
  focusOnShow,
}: FlowGraphViewProps) {
  const graph = flowGraph(steps.steps);
  const [clicked, setClicked] = useState<string | null>(null);
  const clickedAt = lines.findIndex(({ id }) => id === clicked);
  const picked = lines[clickedAt === -1 ? (current ?? 0) : clickedAt] ?? null;
  return (
    <div className="flex flex-col border-t md:flex-row">
      <FlowGraphCanvas
        graph={graph}
        nodes={{
          steps: steps.steps,
          lines,
          current,
          picked: picked?.id ?? null,
          onPick: setClicked,
          focusOnShow,
        }}
      />
      {picked !== null && (
        <FlowNodePanel taskId={taskId} line={picked} now={now} />
      )}
    </div>
  );
}
