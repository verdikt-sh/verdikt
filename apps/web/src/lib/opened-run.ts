import type { StepTarget, StepWithRuns } from "@repo/sdk";

import { lastRoundOf, variantsOf } from "~/lib/step-variants";

export function openedRunOf(step: StepWithRuns): StepTarget | null {
  const stepRuns = lastRoundOf(step);
  const kept = variantsOf(step)?.find((variant) => variant.kept === "kept");
  const opened =
    stepRuns.find(({ merge }) => merge !== null) ??
    stepRuns.find(({ seq }) => seq === kept?.seq) ??
    (step.status === "failed"
      ? stepRuns.findLast(({ status }) => status === "failed")
      : undefined) ??
    stepRuns.at(-1);
  return opened?.target ?? null;
}
