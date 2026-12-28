import type { AgentModel, FlowDefaults, FlowDetail, FlowStep } from "@repo/sdk";
import {
  AGENT_OWN_MODEL,
  type ModelFamily,
  type PlayedWith,
  stepModelOf,
} from "@repo/sdk/step-model";

import type { AgentNameOf } from "~/lib/agents";
import { modelOf } from "~/lib/choices";
import { EFFORT_LABELS } from "~/lib/effort";
import { runsInSession } from "~/lib/flow-step";

const DEFAULT = "Default";

export function joined(labels: readonly (string | null)[]): string {
  return labels.filter((label) => label !== null).join(" · ");
}

export function stepSettingsOf({
  step,
  defaults,
  byDefault,
  agents,
  models,
  agentNameOf,
}: {
  step: Pick<FlowStep, "agent" | "model" | "effort">;
  defaults: FlowDefaults;
  byDefault: string;
  agents: readonly ModelFamily[];
  models: readonly AgentModel[] | undefined;
  agentNameOf: AgentNameOf;
}): string {
  const { model } = stepModelOf(step, {
    played: {
      agent: byDefault,
      model: AGENT_OWN_MODEL,
      flowModel: defaults.model,
    },
    agents,
  });
  const modelLabel =
    model === AGENT_OWN_MODEL
      ? null
      : (modelOf(model, models)?.displayName ?? model);
  const effort = step.effort ?? defaults.effort;
  const effortLabel = effort === null ? null : EFFORT_LABELS[effort];
  return step.agent === null
    ? joined([modelLabel, effortLabel]) || DEFAULT
    : joined([agentNameOf(step.agent), modelLabel ?? DEFAULT, effortLabel]);
}

export function modelsLeftOut(
  { steps, defaults }: Pick<FlowDetail, "steps" | "defaults">,
  {
    played,
    agents,
  }: {
    played: Omit<PlayedWith, "flowModel">;
    agents: readonly ModelFamily[];
  },
): string[] {
  const leftOut = steps.filter(runsInSession).map(
    (step) =>
      stepModelOf(step, {
        played: { ...played, flowModel: defaults.model },
        agents,
      }).leftOut,
  );
  return [...new Set(leftOut.filter((model) => model !== null))];
}
