import type { AgentModel, FlowDefaults, FlowStep } from "@repo/sdk";

import type { AgentNameOf } from "~/lib/agents";
import { modelOf } from "~/lib/choices";
import { EFFORT_LABELS } from "~/lib/effort";

const DEFAULT = "Default";

function joined(labels: readonly (string | null)[]): string {
  return labels.filter((label) => label !== null).join(" · ");
}

export function stepSettingsOf({
  step,
  defaults,
  models,
  agentNameOf,
}: {
  step: Pick<FlowStep, "agent" | "model" | "effort">;
  defaults: FlowDefaults;
  models: readonly AgentModel[] | undefined;
  agentNameOf: AgentNameOf;
}): string {
  const effort = step.effort ?? defaults.effort;
  const effortLabel = effort === null ? null : EFFORT_LABELS[effort];
  if (step.agent !== null) {
    return joined([
      agentNameOf(step.agent),
      step.model ?? DEFAULT,
      effortLabel,
    ]);
  }
  const model = step.model ?? defaults.model;
  const modelLabel =
    model === null ? null : (modelOf(model, models)?.displayName ?? model);
  return joined([modelLabel, effortLabel]) || DEFAULT;
}
