import type { CostDimension, CostFilter } from "@repo/sdk";

import { capitalized } from "~/lib/capitalized";

const LABEL_PREFIX = "label:";

type LabelDimension = Extract<CostDimension, `label:${string}`>;

type Universal = Exclude<CostDimension, LabelDimension>;

const NAMES: Record<Universal, string> = {
  task: "Task",
  session: "Session",
  work: "Work",
  flow: "Flow",
  step: "Step",
  skill: "Skill",
  model: "Model",
  agent: "Agent",
  member: "Member",
  organisation: "Organization",
  repository: "Repository",
  day: "Day",
  week: "Week",
  month: "Month",
};

const WORK_DIMENSIONS: readonly CostDimension[] = [
  "task",
  "session",
  "flow",
  "step",
  "skill",
  "model",
  "agent",
  "member",
  "organisation",
  "repository",
];

const DATES: readonly CostDimension[] = ["day", "week", "month"];

const CHOSEN: readonly CostDimension[] = [...WORK_DIMENSIONS, ...DATES];

const CODE_NAMES: readonly CostDimension[] = [
  "flow",
  "step",
  "skill",
  "repository",
];

export type OnlySome = { members: boolean; organisations: boolean };

export type DimensionGroups = {
  work: readonly CostDimension[];
  dates: readonly CostDimension[];
  labels: readonly CostDimension[];
};

export function isLabelDimension(by: CostDimension): by is LabelDimension {
  return by.startsWith(LABEL_PREFIX);
}

export function labelKeyOf(by: CostDimension): string | null {
  return isLabelDimension(by) ? by.slice(LABEL_PREFIX.length) : null;
}

export function labelDimensionOf(key: string): CostDimension {
  return `${LABEL_PREFIX}${key}`;
}

export function isDateDimension(by: CostDimension): boolean {
  return DATES.includes(by);
}

export function isCodeName(by: CostDimension): boolean {
  return CODE_NAMES.includes(by);
}

export function dimensionName(by: CostDimension): string {
  return isLabelDimension(by)
    ? capitalized(by.slice(LABEL_PREFIX.length))
    : NAMES[by];
}

function isShown(by: CostDimension, shows: OnlySome): boolean {
  return (
    (by !== "member" || shows.members) &&
    (by !== "organisation" || shows.organisations)
  );
}

export function shownDimension(
  value: unknown,
  shows: OnlySome,
): CostDimension | null {
  if (
    typeof value === "string" &&
    value.startsWith(LABEL_PREFIX) &&
    value.length > LABEL_PREFIX.length
  ) {
    return labelDimensionOf(value.slice(LABEL_PREFIX.length));
  }
  return CHOSEN.find((by) => by === value && isShown(by, shows)) ?? null;
}

export function dimensionGroups(
  known: readonly CostDimension[],
  shows: OnlySome,
): DimensionGroups {
  return {
    work: WORK_DIMENSIONS.filter((by) => isShown(by, shows)),
    dates: DATES,
    labels: known.filter(isLabelDimension),
  };
}

export function isOneInSession(by: CostDimension): boolean {
  return by !== "model" && by !== "session" && !isDateDimension(by);
}

export function levelsOf({
  by,
  thenBy,
}: {
  by: CostDimension;
  thenBy: CostDimension | null;
}): CostDimension[] {
  const levels = thenBy === null ? [by] : [by, thenBy];
  if (!levels.includes("task") && !levels.includes("session")) {
    levels.push("task");
  }
  return levels.at(-1) === "session" ? levels : [...levels, "work"];
}

export function withFilter(
  filters: readonly CostFilter[],
  added: CostFilter,
): CostFilter[] {
  return [...withoutFilter(filters, added.by), added];
}

export function withoutFilter(
  filters: readonly CostFilter[],
  removed: CostDimension,
): CostFilter[] {
  return filters.filter(({ by }) => by !== removed);
}

export function toggledFilter(
  filters: readonly CostFilter[],
  { by, key }: { by: CostDimension; key: string | null },
): CostFilter[] {
  const known = filters.find((filter) => filter.by === by);
  if (known === undefined) {
    return [...filters, { by, in: [key] }];
  }
  const kept = known.in.includes(key)
    ? known.in.filter((one) => one !== key)
    : [...known.in, key];
  return kept.length === 0
    ? withoutFilter(filters, by)
    : filters.map((filter) => (filter.by === by ? { by, in: kept } : filter));
}
