import type {
  FlowRunStep,
  StepsOfRun,
  StepWithRuns,
  SubFlowRun,
  TaskRunStep,
} from "@repo/sdk";

import { flowStepLabel } from "~/lib/flow-entries";
import type { FrameToLay } from "~/lib/flow-graph";
import { runLook } from "~/lib/run-look";

export type SubFlowSteps = { sub: SubFlowRun; steps: StepsOfRun };

export function childrenOf(
  runSteps: readonly TaskRunStep[],
  flowSteps: readonly FlowRunStep[] | null,
): ReadonlyMap<string, SubFlowRun> {
  const framed = new Set(
    (flowSteps ?? []).flatMap((step) =>
      step.kind === "flow" && !step.foreach ? [step.id] : [],
    ),
  );
  return new Map(
    runSteps.flatMap(({ stepId, sub }) =>
      sub !== null && framed.has(stepId) ? [[stepId, sub] as const] : [],
    ),
  );
}

export function nodesOf(
  step: Pick<StepWithRuns, "id">,
  subFlow: SubFlowSteps,
): FrameToLay {
  const label = flowStepLabel(step.id, subFlow.sub.flowName);
  const look = runLook(subFlow.sub);
  return {
    label:
      look.glyph === "paused"
        ? `${label} · ${look.label.toLowerCase()}`
        : label,
    steps: subFlow.steps.steps.map(({ id, next }) => ({ id, next })),
  };
}
