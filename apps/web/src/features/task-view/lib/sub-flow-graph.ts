import type {
  FlowRunStep,
  StepsOfRun,
  StepWithRuns,
  SubFlowRun,
  TaskRunStep,
} from "@repo/sdk";

import { flowStepLabel } from "~/lib/flow-entries";
import type { FrameToLay } from "~/lib/flow-graph";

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
  return {
    label: flowStepLabel(step.id, subFlow.sub.flowName),
    steps: subFlow.steps.steps.map(({ id, next }) => ({ id, next })),
  };
}
