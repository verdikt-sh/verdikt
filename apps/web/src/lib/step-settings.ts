import type { AgentModel, FlowDefaults, FlowStep } from "@repo/sdk";
import { effortUsedOf } from "@repo/sdk/start-choice";
import {
  AGENT_OWN_MODEL,
  type ModelFamily,
  type PlayedWith,
  stepModelOf,
} from "@repo/sdk/step-model";

import type { AgentNameOf } from "~/lib/agents";
import { modelOf } from "~/lib/choices";
import { EFFORT_LABELS } from "~/lib/effort";

export type PlayedChoice = Omit<PlayedWith, "flowModel">;

const DEFAULT = "Default";

export function joined(labels: readonly (string | null)[]): string {
  return labels.filter((label) => label !== null).join(" · ");
}

export function stepSettingsOf({
  step,
  defaults,
  played,
  agents,
  models,
  agentNameOf,
}: {
  step: Pick<FlowStep, "agent" | "model" | "effort">;
  defaults: FlowDefaults;
  played: PlayedChoice;
  agents: readonly ModelFamily[];
  models: readonly AgentModel[] | undefined;
  agentNameOf: AgentNameOf;
}): string {
  const { model } = stepModelOf(step, {
    played: { ...played, flowModel: defaults.model },
    agents,
  });
  const row = modelOf(model, models);
  const modelLabel =
    model === AGENT_OWN_MODEL ? null : (row?.displayName ?? model);
  const effort = step.effort ?? defaults.effort;
  const effortLabel =
    effort === null || row?.effortLevels.length === 0
      ? null
      : EFFORT_LABELS[effortUsedOf(effort, row)];
  return step.agent === null
    ? joined([modelLabel, effortLabel]) || DEFAULT
    : joined([agentNameOf(step.agent), modelLabel ?? DEFAULT, effortLabel]);
}
