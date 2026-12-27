import type { Effort, PermissionMode } from "./preference.contract.js";

export const EFFORTS: readonly Effort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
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
  source: "aliases" | "claude-code";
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
  if (list.source === "aliases") {
    return true;
  }
  const row = modelRowOf(model, list.models);
  return row !== null && !row.disabled;
}

export function effortAmong(
  wanted: Effort,
  levels: readonly Effort[],
): Effort | null {
  const ordered = EFFORTS.filter((level) => levels.includes(level));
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
