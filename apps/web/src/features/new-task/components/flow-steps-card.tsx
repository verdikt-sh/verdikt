import type { FlowStep } from "@repo/sdk";

import { Card, CardHeader, CardTitle } from "~/components/ui/card";
import type { FormValues } from "~/features/new-task/lib/flow-form";
import { stepTitleOf } from "~/lib/flow-step";
import { formatCount } from "~/lib/format";
import { listCountOf, variantStepLineOf } from "~/lib/run-again";

function doesOf(step: FlowStep, values: FormValues): string {
  return step.variantStep
    ? variantStepLineOf(listCountOf(values[step.listInput ?? ""] ?? ""))
    : stepTitleOf(step);
}

export function FlowStepsCard({
  steps,
  values,
}: {
  steps: readonly FlowStep[];
  values: FormValues;
}) {
  if (!steps.some((step) => step.variantStep)) {
    return null;
  }
  return (
    <Card size="list">
      <CardHeader className="px-3 py-2">
        <CardTitle>
          <span className="flex items-baseline gap-2">
            <span>Steps</span>
            <span className="font-normal text-note-muted">from the file</span>
          </span>
        </CardTitle>
      </CardHeader>
      <ol aria-label="Steps" className="flex flex-col divide-y">
        {steps.map((step, index) => (
          <li key={step.id} className="flex items-center gap-4 px-3 py-2">
            <span className="w-24 shrink-0 truncate font-mono">{step.id}</span>
            <span
              className={
                step.variantStep
                  ? "min-w-0 flex-1 truncate text-note-muted"
                  : "min-w-0 flex-1 truncate font-mono text-note-muted"
              }
            >
              {doesOf(step, values)}
            </span>
            <span className="shrink-0 text-note-muted tabular-nums">
              {formatCount(index + 1)} of {formatCount(steps.length)}
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
