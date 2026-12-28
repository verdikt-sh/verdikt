import type { FlowDefaults, FlowStep } from "@repo/sdk";
import { Sparkles } from "lucide-react";

import { useAgentModels, useAgentNames } from "~/api/agent.queries";
import { LongText } from "~/components/long-text";
import { Badge } from "~/components/ui/badge";
import { Card } from "~/components/ui/card";
import { StepTestButton } from "~/features/flows/components/step-test";
import {
  CanUse,
  StepToolLink,
  StepWith,
} from "~/features/flows/components/step-tools";
import { STEP_KINDS, stepNameOf } from "~/lib/flow-step";
import { stepSettingsOf } from "~/lib/step-settings";

type StepCardProps = {
  flowId: string;
  test: { open: boolean; onToggle: () => void } | null;
  index: number;
  step: FlowStep;
  defaults: FlowDefaults;
};

function noteOf({ description, kind, skill }: FlowStep): string {
  const named = kind === "script" || kind === "workflow";
  return description ?? (named ? skill : "");
}

export function StepCard({
  flowId,
  test,
  index,
  step,
  defaults,
}: StepCardProps) {
  const models = useAgentModels(step.agent ?? undefined).data?.models;
  const agentNameOf = useAgentNames();
  return (
    <Card size="snippet">
      <div className="grid h-10 grid-cols-[1.25rem_minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-2 pr-1 pl-3 text-item">
        <span className="text-note-muted tabular-nums">{index + 1}</span>
        <span className="truncate font-mono">{stepNameOf(step)}</span>
        {step.kind === "tool" ? (
          <StepToolLink flowId={flowId} step={step} />
        ) : (
          <span title={noteOf(step)} className="truncate text-note-muted">
            {noteOf(step)}
          </span>
        )}
        <span className="flex items-center gap-1.5 px-2 text-note-muted">
          {step.kind === "skill" && (
            <>
              <Sparkles aria-hidden="true" className="size-3.5" />
              {stepSettingsOf({ step, defaults, models, agentNameOf })}
            </>
          )}
          {step.confirm && <Badge variant="caution">Asks first</Badge>}
          <Badge variant="tag">{STEP_KINDS[step.kind]}</Badge>
          {step.kind === "script" && test !== null && (
            <StepTestButton
              stepId={step.id}
              open={test.open}
              onToggle={test.onToggle}
            />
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
      <StepWith step={step} />
      {step.tools.length > 0 && <CanUse flowId={flowId} step={step} />}
    </Card>
  );
}
