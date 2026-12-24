import type { ClaudeModel, FlowDefaults, FlowStep } from "@repo/sdk";

import { modelOf } from "~/lib/choices";
import { EFFORT_LABELS } from "~/lib/effort";

export function stepSettingsOf({
  step,
  defaults,
  models,
}: {
  step: Pick<FlowStep, "model" | "effort">;
  defaults: FlowDefaults;
  models: readonly ClaudeModel[] | undefined;
}): string {
  const model = step.model ?? defaults.model;
  const effort = step.effort ?? defaults.effort;
  const labels = [
    model === null ? null : (modelOf(model, models)?.displayName ?? model),
    effort === null ? null : EFFORT_LABELS[effort],
  ].filter((label) => label !== null);
  return labels.length === 0 ? "Default" : labels.join(" · ");
}
