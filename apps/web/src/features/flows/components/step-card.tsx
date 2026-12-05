import type { ClaudeModel, FlowDefaults, FlowStep } from "@repo/sdk";
import { Sparkles } from "lucide-react";

import { Card } from "~/components/ui/card";
import { modelOf } from "~/lib/choices";
import { cn } from "~/lib/cn";
import { EFFORT_LABELS } from "~/lib/effort";

type StepCardProps = {
  index: number;
  step: FlowStep;
  defaults: FlowDefaults;
  models: readonly ClaudeModel[] | undefined;
};

function settingsOf({
  step,
  defaults,
  models,
}: Omit<StepCardProps, "index">): string {
  const model = step.model ?? defaults.model;
  const effort = step.effort ?? defaults.effort;
  const labels = [
    model === null ? null : (modelOf(model, models)?.displayName ?? model),
    effort === null ? null : EFFORT_LABELS[effort],
  ].filter((label) => label !== null);
  return labels.length === 0 ? "Default" : labels.join(" · ");
}

export function StepCard({ index, step, defaults, models }: StepCardProps) {
  return (
    <Card size="snippet">
      <div className="grid h-10 grid-cols-[1.25rem_minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-2 pr-1 pl-3 text-item">
        <span className="text-note-muted tabular-nums">{index + 1}</span>
        <span className="truncate font-mono">/{step.skill}</span>
        <span
          className={cn(
            "truncate text-note-muted",
            step.problem !== null && "text-destructive",
          )}
        >
          {step.problem ?? step.description}
        </span>
        <span className="flex items-center gap-1.5 px-2 text-note-muted">
          <Sparkles aria-hidden="true" className="size-3.5" />
          {settingsOf({ step, defaults, models })}
        </span>
      </div>
    </Card>
  );
}
