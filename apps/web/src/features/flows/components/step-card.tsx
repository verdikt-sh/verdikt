import type { ClaudeModel, FlowDefaults, FlowStep } from "@repo/sdk";
import { Sparkles } from "lucide-react";

import { Badge } from "~/components/ui/badge";
import { Card } from "~/components/ui/card";
import { StepTestButton } from "~/features/flows/components/step-test";
import { modelOf } from "~/lib/choices";
import { cn } from "~/lib/cn";
import { EFFORT_LABELS } from "~/lib/effort";
import { STEP_KINDS, stepTitleOf } from "~/lib/flow-step";

type StepCardProps = {
  flowId: string;
  index: number;
  step: FlowStep;
  defaults: FlowDefaults;
  models: readonly ClaudeModel[] | undefined;
};

function settingsOf({
  step,
  defaults,
  models,
}: Omit<StepCardProps, "index" | "flowId">): string {
  const model = step.model ?? defaults.model;
  const effort = step.effort ?? defaults.effort;
  const labels = [
    model === null ? null : (modelOf(model, models)?.displayName ?? model),
    effort === null ? null : EFFORT_LABELS[effort],
  ].filter((label) => label !== null);
  return labels.length === 0 ? "Default" : labels.join(" · ");
}

export function StepCard({
  flowId,
  index,
  step,
  defaults,
  models,
}: StepCardProps) {
  return (
    <Card size="snippet">
      <div
        className={cn(
          "grid grid-cols-[1.25rem_minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-2 pr-1 pl-3 text-item",
          step.args === null ? "h-10" : "min-h-10 py-1.5",
        )}
      >
        <span className="text-note-muted tabular-nums">{index + 1}</span>
        <span className="flex min-w-0 flex-col font-mono">
          <span className="truncate">{stepTitleOf(step)}</span>
          {step.args === null ? null : (
            <span className="text-note-muted wrap-break-word">{step.args}</span>
          )}
        </span>
        <span
          className={cn(
            "truncate text-note-muted",
            step.problem !== null && "text-destructive",
          )}
        >
          {step.problem ?? step.description}
        </span>
        <span className="flex items-center gap-1.5 px-2 text-note-muted">
          {step.kind === "skill" && (
            <>
              <Sparkles aria-hidden="true" className="size-3.5" />
              {settingsOf({ step, defaults, models })}
            </>
          )}
          <Badge variant="tag">{STEP_KINDS[step.kind]}</Badge>
          {step.kind === "script" && (
            <StepTestButton flowId={flowId} stepId={step.id} />
          )}
        </span>
      </div>
    </Card>
  );
}
