import type { Agent } from "./agent-provider.contract.js";
import type {
  Effort,
  PermissionMode,
  Preferences,
  SetPreferenceInput,
} from "./preference.contract.js";

export const EFFORTS: readonly Effort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
  "persistent",
];

const ONE_MILLION_CONTEXT = "[1m]";

export interface StartModel {
  value: string;
  resolvedModel: string | null;
  effortLevels: readonly Effort[];
  supportsFastMode: boolean;
  disabled: boolean;
}

export interface StartModels<Row extends StartModel = StartModel> {
  models: readonly Row[];
  complete: boolean;
}

export interface StartPreferences {
  model: string;
  effort: Effort;
  permissionMode: PermissionMode;
  fastMode: boolean;
}

export interface StartChoice extends StartPreferences {
  offered: boolean;
}

export function withoutLongContext(model: string): string {
  return model.endsWith(ONE_MILLION_CONTEXT)
    ? model.slice(0, -ONE_MILLION_CONTEXT.length)
    : model;
}

export function modelRowOf<Row extends StartModel>(
  model: string,
  rows: readonly Row[],
): Row | null {
  const bare = withoutLongContext(model);
  return (
    rows.find((row) => row.value === model) ??
    rows.find((row) => row.value === bare) ??
    rows.find((row) => row.resolvedModel === bare) ??
    null
  );
}

export function isModelOffered(model: string, list: StartModels): boolean {
  if (!list.complete) {
    return true;
  }
  const row = modelRowOf(model, list.models);
  return row !== null && !row.disabled;
}

export function effortAmong<Level extends Effort>(
  wanted: Effort,
  levels: readonly Level[],
): Level | null {
  const ordered = levels.toSorted(
    (one, other) => EFFORTS.indexOf(one) - EFFORTS.indexOf(other),
  );
  const rank = EFFORTS.indexOf(wanted);
  return (
    ordered.findLast((level) => EFFORTS.indexOf(level) <= rank) ??
    ordered[0] ??
    null
  );
}

export function effortUsedOf(effort: Effort, row: StartModel | null): Effort {
  return effortAmong(effort, row?.effortLevels ?? EFFORTS) ?? effort;
}

export function startChoiceFrom(
  preferences: StartPreferences,
  list: StartModels | null,
): StartChoice {
  const row = modelRowOf(preferences.model, list?.models ?? []);
  return {
    model: preferences.model,
    permissionMode: preferences.permissionMode,
    effort: effortUsedOf(preferences.effort, row),
    fastMode: preferences.fastMode && row?.supportsFastMode === true,
    offered: list === null || isModelOffered(preferences.model, list),
  };
}

export type StartingAgent = Pick<Agent, "id" | "ownPreferences">;

type OneOf<Values> = {
  [Name in keyof Values]: { name: Name; value: Values[Name] };
}[keyof Values];

export type KeptPreferences = StartPreferences &
  Pick<Preferences, "agentChoices">;

export type ChoiceChange = OneOf<StartPreferences>;

const FIRST_EFFORT = "high";

const FIRST_CHOICE = {
  model: "default",
  effort: null,
  permissionMode: "own",
  fastMode: false,
} as const;

export function keptChoiceOf(
  preferences: KeptPreferences,
  agent: StartingAgent,
): StartPreferences {
  if (agent.ownPreferences) {
    return preferences;
  }
  const kept = preferences.agentChoices[agent.id] ?? FIRST_CHOICE;
  return { ...kept, effort: kept.effort ?? FIRST_EFFORT };
}

export function choiceSettingOf(
  preferences: KeptPreferences,
  { agent, change }: { agent: StartingAgent; change: ChoiceChange },
): SetPreferenceInput {
  if (agent.ownPreferences) {
    return change;
  }
  return {
    name: "agentChoices",
    value: {
      ...preferences.agentChoices,
      [agent.id]: {
        ...(preferences.agentChoices[agent.id] ?? FIRST_CHOICE),
        [change.name]: change.value,
      },
    },
  };
}
