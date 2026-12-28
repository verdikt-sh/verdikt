import type {
  Agent,
  AgentModel,
  AgentModels,
  Effort,
  Model,
  PermissionMode,
} from "@repo/sdk";
import {
  EFFORTS,
  effortUsedOf,
  modelRowOf,
  type StartChoice,
  startChoiceFrom,
  type StartPreferences,
} from "@repo/sdk/start-choice";
import type { ReactNode } from "react";

import { EFFORT_LABELS } from "~/lib/effort";
import { messageOf } from "~/lib/messages";

export type Choice<Value extends string> = {
  value: Value;
  label: string;
  icon?: ReactNode;
  detail?: string;
  description: string | null;
};

export type OfferedModels = {
  models: readonly AgentModel[] | undefined;
  agent: Agent | null;
};

const DEFAULT_CHOICE = "Default";

const COMMON_EFFORTS: readonly Effort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

export const NOT_OFFERED = messageOf("AGENT.MODEL_NOT_LISTED");

export function fastModeOf(agent: Agent | null): {
  name: string;
  hint: string;
} {
  const cost = agent?.fastModeCost ?? null;
  return cost === null
    ? { name: "Fast mode", hint: "Faster output" }
    : { name: `Fast mode, ${cost}`, hint: `Faster output, ${cost}` };
}

export function permissionChoicesOf(
  agent: Agent | null,
): Choice<PermissionMode>[] {
  return (agent?.permissionModes ?? []).map(({ mode, label, description }) => ({
    value: mode,
    label,
    description,
  }));
}

function descriptionOf(model: AgentModel, agent: Agent | null): string | null {
  if (!model.isDefault) {
    return model.description;
  }
  if (model.displayName === DEFAULT_CHOICE && model.description !== null) {
    return model.description;
  }
  const byDefault =
    agent === null ? DEFAULT_CHOICE : `Default in ${agent.label}`;
  return model.description === null
    ? byDefault
    : `${model.description} · ${byDefault}`;
}

function offeredAmong(
  { models, agent }: OfferedModels,
  older: boolean,
): Choice<Model>[] {
  return (models ?? [])
    .filter((model) => !model.disabled && model.older === older)
    .map((model) => ({
      value: model.value,
      label: model.displayName,
      ...(model.older || model.version === null
        ? {}
        : { detail: model.version }),
      description: descriptionOf(model, agent),
    }));
}

export function modelChoicesOf(offered: OfferedModels): Choice<Model>[] {
  return offeredAmong(offered, false);
}

export function olderModelChoicesOf(offered: OfferedModels): Choice<Model>[] {
  return offeredAmong(offered, true);
}

export function modelOf(
  value: Model,
  models: readonly AgentModel[] | undefined,
): AgentModel | null {
  return models === undefined ? null : modelRowOf(value, models);
}

export function effortLevelsAmong(models: readonly AgentModel[]): Effort[] {
  return EFFORTS.filter((level) =>
    models.some(
      ({ disabled, effortLevels }) => !disabled && effortLevels.includes(level),
    ),
  );
}

function effortLevelsOf(
  model: AgentModel | null,
  models: readonly AgentModel[],
): readonly Effort[] {
  if (model !== null) {
    return effortLevelsAmong([{ ...model, disabled: false }]);
  }
  const levels = effortLevelsAmong(models);
  return levels.length === 0 ? COMMON_EFFORTS : levels;
}

export function effortChoicesOf(
  model: AgentModel | null,
  { kept, models }: { kept: Effort | null; models: readonly AgentModel[] },
): Choice<Effort>[] {
  const byDefault = kept === null ? null : effortUsedOf(kept, model);
  return effortLevelsOf(model, models).map((level) => ({
    value: level,
    label: EFFORT_LABELS[level],
    description: level === byDefault ? DEFAULT_CHOICE : null,
  }));
}

export function withEffort<Kept extends Pick<StartPreferences, "effort">>(
  preferences: Kept | undefined,
  effort: Effort | null,
): Kept | undefined {
  return preferences === undefined || effort === null
    ? preferences
    : { ...preferences, effort };
}

export function startChoiceOf(
  preferences: StartPreferences | undefined,
  answer: AgentModels | undefined,
): StartChoice | null {
  return preferences === undefined
    ? null
    : startChoiceFrom(preferences, answer ?? null);
}
