import type { FlowRun, StepsOfRun, TaskRunStep } from "@repo/sdk";
import type { RefObject } from "react";

import { useStepsOfRun, useTaskRuns } from "~/api/flow.queries";
import { useScriptRuns } from "~/api/script.queries";
import { FlowGraphFrame } from "~/components/flow-graph-frame";
import { LinkedStepNode, SubFlowNodes } from "~/components/run-graph-nodes";
import { useRunGraph } from "~/hooks/use-run-graph";
import { stepLines, type StepLine } from "~/lib/step-runs";

const NO_STEPS: readonly TaskRunStep[] = [];

export function RunBehind({
  taskId,
  run,
  over,
}: {
  taskId: string;
  run: FlowRun;
  over: RefObject<HTMLElement | null>;
}) {
  const { steps } = useStepsOfRun(run.runId);
  const scripts = useScriptRuns(run.runId);
  const runSteps =
    useTaskRuns([taskId]).find(({ runId }) => runId === run.runId)?.steps ??
    NO_STEPS;
  if (steps === null || scripts.loading) {
    return null;
  }
  const lines = stepLines({
    run: steps,
    scripts: scripts.runs,
    runSteps,
  });
  return (
    <RunDrawn
      taskId={taskId}
      run={run}
      runSteps={runSteps}
      steps={steps}
      lines={lines}
      over={over}
    />
  );
}

function RunDrawn({
  taskId,
  run,
  runSteps,
  steps,
  lines,
  over,
}: {
  taskId: string;
  run: FlowRun;
  runSteps: readonly TaskRunStep[];
  steps: StepsOfRun;
  lines: readonly StepLine[];
  over: RefObject<HTMLElement | null>;
}) {
  const { graph, subFlows } = useRunGraph({
    run,
    steps,
    runSteps,
  });
  const on = steps.steps[run.stepIndex]?.id ?? null;
  return (
    <FlowGraphFrame
      graph={graph}
      focusOnShow={false}
      layout="filled"
      opensOn={on}
      over={over}
    >
      {graph.frames.map((frame) => {
        const subFlow = subFlows.get(frame.id);
        return subFlow === undefined ? null : (
          <SubFlowNodes
            key={frame.id}
            taskId={taskId}
            frame={frame}
            subFlow={subFlow}
          />
        );
      })}
      {graph.nodes.map((box) => {
        const index = steps.steps.findIndex(({ id }) => id === box.id);
        const step = steps.steps[index];
        const line = lines[index];
        return step === undefined || line === undefined ? null : (
          <LinkedStepNode
            key={box.id}
            taskId={taskId}
            box={box}
            step={step}
            line={line}
            current={index === run.stepIndex}
            opened={index === run.stepIndex}
            joins={graph.joins.includes(step.id)}
          />
        );
      })}
    </FlowGraphFrame>
  );
}
