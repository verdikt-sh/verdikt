import type { FlowRun } from "@repo/sdk";

import { stepLabel } from "~/lib/flow-entries";
import { formatCount } from "~/lib/format";

function currentLabel(run: FlowRun): string {
  const step = run.steps[run.stepIndex];
  if (step === undefined) {
    return "";
  }
  return step.kind === "skill" ? stepLabel(step) : step.id;
}

export function SubStepHeading({ run }: { run: FlowRun }) {
  if (run.parent === null) {
    return <span className="min-w-0 truncate font-mono">/{run.flowName}</span>;
  }
  return (
    <span className="min-w-0 truncate font-mono">
      /{run.parent.flowName}
      <span className="text-muted-foreground">
        {" › "}
        {run.parent.stepId}
        {" › "}
        {currentLabel(run)}
      </span>
    </span>
  );
}

export function stepCountOf(run: FlowRun): string {
  const own = `${formatCount(run.stepIndex + 1)} of ${formatCount(run.steps.length)}`;
  if (run.parent === null) {
    return `Step ${own}`;
  }
  const { stepIndex, stepCount } = run.parent;
  return `Step ${formatCount(stepIndex + 1)} of ${formatCount(stepCount)} · sub-step ${own}`;
}
