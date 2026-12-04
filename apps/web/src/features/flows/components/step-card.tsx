import type {
  ClaudeModel,
  Effort,
  FlowDefaults,
  FlowEdit,
  FlowStep,
} from "@repo/sdk";
import { ChevronDown, Sparkles } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { modelChoicesOf, modelOf } from "~/lib/choices";
import { cn } from "~/lib/cn";
import { EFFORT_LABELS, EFFORTS } from "~/lib/effort";

const FLOW_DEFAULT = "";

const FLOW_DEFAULT_LABEL = "Flow default";

type StepCardProps = {
  index: number;
  step: FlowStep;
  defaults: FlowDefaults;
  models: readonly ClaudeModel[] | undefined;
  onEdit: ((edit: FlowEdit) => void) | null;
};

type StepMenuProps = StepCardProps & { onEdit: (edit: FlowEdit) => void };

function settingsOf({
  step,
  defaults,
  models,
}: Pick<StepCardProps, "step" | "defaults" | "models">): string {
  const model = step.model ?? defaults.model;
  const effort = step.effort ?? defaults.effort;
  const labels = [
    model === null ? null : (modelOf(model, models)?.displayName ?? model),
    effort === null ? null : EFFORT_LABELS[effort],
  ].filter((label) => label !== null);
  return labels.length === 0 ? "Default" : labels.join(" · ");
}

function effortOf(value: string): Effort | null {
  return EFFORTS.find((effort) => effort === value) ?? null;
}

function StepSettings({
  step,
  defaults,
  models,
}: Pick<StepCardProps, "step" | "defaults" | "models">) {
  return (
    <span className="flex items-center gap-1.5 px-2 text-note-muted">
      <Sparkles aria-hidden="true" className="size-3.5" />
      {settingsOf({ step, defaults, models })}
    </span>
  );
}

function StepMenu({ index, step, defaults, models, onEdit }: StepMenuProps) {
  const inherited = step.model === null && step.effort === null;
  const settings = settingsOf({ step, defaults, models });
  const offered = modelChoicesOf(models);
  const choices =
    step.model === null || offered.some((choice) => choice.value === step.model)
      ? offered
      : [...offered, { value: step.model, label: step.model }];
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost-muted"
          size="prompt-choice"
          aria-label={`Step ${String(index + 1)} settings: ${settings}`}
        >
          <Sparkles aria-hidden="true" />
          <span
            className={inherited ? "text-muted-foreground" : "text-foreground"}
          >
            {settings}
          </span>
          <ChevronDown
            aria-hidden="true"
            data-icon="inline-end"
            className="size-3 opacity-60"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel variant="choice">Model</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={step.model ?? FLOW_DEFAULT}
          onValueChange={(value) => {
            onEdit({
              kind: "setStep",
              index,
              model: value === FLOW_DEFAULT ? null : value,
              effort: step.effort,
            });
          }}
        >
          <DropdownMenuRadioItem value={FLOW_DEFAULT} variant="choice">
            {FLOW_DEFAULT_LABEL}
          </DropdownMenuRadioItem>
          {choices.map((choice) => (
            <DropdownMenuRadioItem
              key={choice.value}
              value={choice.value}
              variant="choice"
            >
              {choice.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel variant="choice">Effort</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={step.effort ?? FLOW_DEFAULT}
          onValueChange={(value) => {
            onEdit({
              kind: "setStep",
              index,
              model: step.model,
              effort: effortOf(value),
            });
          }}
        >
          <DropdownMenuRadioItem value={FLOW_DEFAULT} variant="choice">
            {FLOW_DEFAULT_LABEL}
          </DropdownMenuRadioItem>
          {EFFORTS.map((effort) => (
            <DropdownMenuRadioItem key={effort} value={effort} variant="choice">
              {EFFORT_LABELS[effort]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="choice"
          onSelect={() => {
            onEdit({ kind: "removeStep", index });
          }}
        >
          Remove step
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function StepCard(props: StepCardProps) {
  const { index, step, onEdit } = props;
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
        {onEdit === null ? (
          <StepSettings {...props} />
        ) : (
          <StepMenu {...props} onEdit={onEdit} />
        )}
      </div>
    </Card>
  );
}
