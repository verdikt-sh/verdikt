import type {
  ClaudeModel,
  ClaudeModels,
  Effort,
  Model,
  PermissionMode,
  Preferences,
} from "@repo/sdk";
import {
  EFFORTS,
  effortUsedOf,
  modelRowOf,
  type StartChoice,
  startChoiceFrom,
  type StartPreferences,
} from "@repo/sdk/start-choice";

import { EFFORT_LABELS } from "~/lib/effort";
import { messageOf } from "~/lib/messages";

export type Choice<Value extends string> = {
  value: Value;
  label: string;
  detail?: string;
  description: string | null;
};

const DEFAULT_EFFORT = "Default";

export const PERMISSION_CHOICES: readonly Choice<PermissionMode>[] = [
  {
    value: "own",
    label: "Default",
    description: "Your Claude Code settings",
  },
  {
    value: "ask",
    label: "Ask",
    description: "Asks before edits and commands",
  },
  {
    value: "accept-edits",
    label: "Accept edits",
    description: "Edits without asking, asks for commands",
  },
  {
    value: "auto",
    label: "Auto",
    description: "Asks only for risky actions",
  },
  { value: "full-access", label: "Full access", description: "Never asks" },
];

const DEFAULT_IN_CLAUDE_CODE = "Default in Claude Code";

export const FAST_MODE = {
  label: "Fast",
  name: "Fast mode, billed in usage credits",
  hint: "Faster output, billed in usage credits",
} as const;

export const NOT_OFFERED = messageOf("CLAUDE_CODE.MODEL_NOT_LISTED");

function descriptionOf(model: ClaudeModel): string | null {
  if (!model.isDefault) {
    return model.description;
  }
  return model.description === null
    ? DEFAULT_IN_CLAUDE_CODE
    : `${model.description} · ${DEFAULT_IN_CLAUDE_CODE}`;
}

function choiceOf(model: ClaudeModel): Choice<Model> {
  return {
    value: model.value,
    label: model.displayName,
    ...(model.older || model.version === null ? {} : { detail: model.version }),
    description: descriptionOf(model),
  };
}

function offeredAmong(
  models: readonly ClaudeModel[] | undefined,
  older: boolean,
): Choice<Model>[] {
  return (models ?? [])
    .filter((model) => !model.disabled && model.older === older)
    .map(choiceOf);
}

export function modelChoicesOf(
  models: readonly ClaudeModel[] | undefined,
): Choice<Model>[] {
  return offeredAmong(models, false);
}

export function olderModelChoicesOf(
  models: readonly ClaudeModel[] | undefined,
): Choice<Model>[] {
  return offeredAmong(models, true);
}

export function modelOf(
  value: Model,
  models: readonly ClaudeModel[] | undefined,
): ClaudeModel | null {
  return models === undefined ? null : modelRowOf(value, models);
}

function effortLevelsOf(model: ClaudeModel | null): Effort[] {
  return EFFORTS.filter(
    (level) => model === null || model.effortLevels.includes(level),
  );
}

export function effortChoicesOf(
  model: ClaudeModel | null,
  kept: Effort | null,
): Choice<Effort>[] {
  const byDefault = kept === null ? null : effortUsedOf(kept, model);
  return effortLevelsOf(model).map((level) => ({
    value: level,
    label: EFFORT_LABELS[level],
    description: level === byDefault ? DEFAULT_EFFORT : null,
  }));
}

export function withEffort<Kept extends Pick<Preferences, "effort">>(
  preferences: Kept | undefined,
  effort: Effort | null,
): Kept | undefined {
  return preferences === undefined || effort === null
    ? preferences
    : { ...preferences, effort };
}

export function startChoiceOf(
  preferences: StartPreferences | undefined,
  answer: ClaudeModels | undefined,
): StartChoice | null {
  return preferences === undefined
    ? null
    : startChoiceFrom(preferences, answer ?? null);
}
