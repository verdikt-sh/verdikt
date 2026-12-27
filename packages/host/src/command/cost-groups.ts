import type { RunnerPlace } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { objectNamed } from "@repo/host/command/object-names";
import type {
  CostChoices,
  CostDimension,
  CostFilter,
  CostRange,
  CostScope,
} from "@repo/sdk";

export interface CostPeriodOptions {
  readonly period: string | null;
  readonly from: string | null;
  readonly to: string | null;
}

const HELP = "verdikt help cost report";
const CHOICES = "verdikt cost report --filters";
const LABEL = "label:";
const NONE = "none";
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/u;
const DAYS: ReadonlyMap<string, number | null> = new Map([
  ["7d", 7],
  ["30d", 30],
  ["90d", 90],
  ["1y", 365],
  ["all", null],
]);

const GROUPS: ReadonlyMap<string, CostDimension> = new Map<
  string,
  CostDimension
>([
  ["task", "task"],
  ["session", "session"],
  ["work", "work"],
  ["flow", "flow"],
  ["step", "step"],
  ["skill", "skill"],
  ["model", "model"],
  ["agent", "agent"],
  ["member", "member"],
  ["organization", "organisation"],
  ["repo", "repository"],
  ["day", "day"],
  ["week", "week"],
  ["month", "month"],
]);

export function groupOf(word: string): CostDimension {
  const key = word.startsWith(LABEL) ? word.slice(LABEL.length) : "";
  const found = key === "" ? GROUPS.get(word) : (`label:${key}` as const);
  if (found === undefined) {
    throw mistyped(
      `The costs are grouped by ${[...GROUPS.keys()].join(", ")} or label:<key>, not by "${word}".`,
      HELP,
    );
  }
  return found;
}

export function groupSaid(group: CostDimension): string {
  return [...GROUPS].find(([, one]) => one === group)?.[0] ?? group;
}

function dayAt(text: string, daysLater = 0): Date {
  const [, year, month, day] = (DAY.exec(text) ?? []).map(Number);
  const at = new Date(year ?? NaN, (month ?? 0) - 1, (day ?? 0) + daysLater);
  const named = new Date(year ?? NaN, (month ?? 0) - 1, day);
  if (Number.isNaN(at.getTime()) || named.getDate() !== day) {
    throw mistyped(`"${text}" is not a day, such as 2026-12-01.`, HELP);
  }
  return at;
}

export function costRange(
  { period, from, to }: CostPeriodOptions,
  now: Date,
): CostRange {
  if (period !== null && from !== null) {
    throw mistyped("Give --period or --from, not both.", HELP);
  }
  const end = to === null ? now : dayAt(to, 1);
  if (from !== null) {
    const start = dayAt(from);
    if (start >= end) {
      throw mistyped("The first day comes after the last one.", HELP);
    }
    return { from: start.toISOString(), to: end.toISOString() };
  }
  const days = DAYS.get(period ?? "30d");
  if (days === undefined) {
    throw mistyped(
      `--period takes one of ${[...DAYS.keys()].join(", ")}.`,
      HELP,
    );
  }
  if (days === null) {
    return { from: null, to: end.toISOString() };
  }
  const start = new Date(end);
  start.setDate(start.getDate() - days);
  return { from: start.toISOString(), to: end.toISOString() };
}

function keyIn(
  { dimensions }: CostChoices,
  { by, value }: { by: CostDimension; value: string },
): string | null {
  const values = dimensions.find((one) => one.by === by)?.values ?? [];
  const named = values.flatMap(({ key, name }) =>
    key === null ? [] : [{ id: key, title: name }],
  );
  const isNamed = named.some(({ id, title }) => [id, title].includes(value));
  return value === NONE && !isNamed
    ? null
    : objectNamed(value, {
        kind: groupSaid(by),
        list: CHOICES,
        objects: named,
      }).id;
}

export async function costFilters(
  { host }: Pick<RunnerPlace, "host">,
  { only, scope }: { only: readonly string[]; scope: CostScope },
): Promise<CostFilter[]> {
  if (only.length === 0) {
    return [];
  }
  const asked = only.map((word) => {
    const equals = word.indexOf("=");
    if (equals < 1) {
      throw mistyped(`--only takes group=value, not "${word}".`, HELP);
    }
    return {
      by: groupOf(word.slice(0, equals)),
      value: word.slice(equals + 1),
    };
  });
  const choices = await host.cost.choices(scope);
  const filters = Map.groupBy(asked, ({ by }) => by);
  return [...filters].map(([by, values]) => ({
    by,
    in: values.map(({ value }) => keyIn(choices, { by, value })),
  }));
}
