import type { ClaudeModel, FlowDefaults, FlowStep } from "@repo/sdk";
import { Sparkles } from "lucide-react";

import { Badge } from "~/components/ui/badge";
import { Card } from "~/components/ui/card";
import { LongText } from "~/features/flows/components/long-text";
import { StepTestButton } from "~/features/flows/components/step-test";
import { modelOf } from "~/lib/choices";
import { EFFORT_LABELS } from "~/lib/effort";
import { flowStepNameOf, STEP_KINDS } from "~/lib/flow-step";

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

function noteOf({ description, kind, skill }: FlowStep): string {
  return description ?? (kind === "script" ? skill : "");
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
      <div className="grid h-10 grid-cols-[1.25rem_minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-2 pr-1 pl-3 text-item">
        <span className="text-note-muted tabular-nums">{index + 1}</span>
        <span className="truncate font-mono">{flowStepNameOf(step)}</span>
        <span title={noteOf(step)} className="truncate text-note-muted">
          {noteOf(step)}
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
      {step.problem !== null && (
        <div className="pr-3 pb-2.5 pl-10">
          <LongText className="text-note-muted text-destructive">
            {step.problem}
          </LongText>
        </div>
      )}
      {step.args !== null && (
        <div className="pr-3 pb-2.5 pl-10">
          <LongText className="font-mono text-note-muted">{step.args}</LongText>
        </div>
      )}
    </Card>
  );
}
