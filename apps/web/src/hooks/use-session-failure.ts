import type { FlowRun } from "@repo/sdk";

import { useStepsOfRun } from "~/api/flow.queries";
import { failureOf } from "~/lib/step-runs";

export function useSessionFailure({
  runId,
  seq,
  stepIndex,
  steps: played,
}: Pick<FlowRun, "runId" | "seq" | "stepIndex" | "steps">): string | null {
  const { steps } = useStepsOfRun(runId);
  const stepRun = steps?.steps
    .flatMap(({ stepRuns }) => stepRuns)
    .find((one) => one.seq === seq);
  return played[stepIndex]?.kind === "skill" && stepRun !== undefined
    ? failureOf(stepRun)
    : null;
}
