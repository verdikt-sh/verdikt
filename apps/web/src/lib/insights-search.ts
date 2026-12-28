import type {
  InsightsPeriod,
  InsightsSkillCaller,
  InsightsSkillLevel,
} from "@repo/sdk";
import {
  type SearchSchemaInput,
  stripSearchParams,
} from "@tanstack/react-router";

const INSIGHTS_PERIODS: readonly InsightsPeriod[] = ["7d", "30d", "90d", "1y"];

const SKILL_LEVELS: readonly InsightsSkillLevel[] = ["org", "repo"];

const SKILL_CALLERS: readonly InsightsSkillCaller[] = [
  "person",
  "flow",
  "agent",
];

export const INSIGHTS_TABS = [
  "costs",
  "overview",
  "skills",
  "frictions",
  "conversations",
  "comments",
  "load",
  "storage",
] as const;

export type InsightsTab = (typeof INSIGHTS_TABS)[number];

type CostsKept = { by: string; in: (string | null)[] };

export type InsightsSearch = {
  tab: InsightsTab;
  period: InsightsPeriod;
  repo?: string | undefined;
  member?: string | undefined;
  level?: InsightsSkillLevel | undefined;
  caller?: InsightsSkillCaller | undefined;
  search: string;
  by?: string | undefined;
  thenBy?: string | undefined;
  date?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  where?: CostsKept[] | undefined;
  sort?: string | undefined;
  dir?: string | undefined;
};

export const INSIGHTS_SEARCH_LENGTH = 200;

const CHOICE_LENGTH = 500;

const MOST_FILTERS = 50;

const DEFAULTS = {
  tab: "costs",
  period: "30d",
  search: "",
} as const satisfies InsightsSearch;

export const insightsSearchMiddlewares = [
  stripSearchParams<InsightsSearch>(DEFAULTS),
];

function textOf(value: unknown, longest: number): string | undefined {
  return typeof value === "string" && value !== ""
    ? value.slice(0, longest)
    : undefined;
}

function costsKeptIn(value: unknown): CostsKept[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const kept = value.slice(0, MOST_FILTERS).flatMap((one: unknown) => {
    if (typeof one !== "object" || one === null) {
      return [];
    }
    const by = textOf(Reflect.get(one, "by"), CHOICE_LENGTH);
    const values: unknown = Reflect.get(one, "in");
    const keys = (Array.isArray(values) ? values : []).filter(
      (key: unknown) => key === null || typeof key === "string",
    );
    return by === undefined || keys.length === 0 ? [] : [{ by, in: keys }];
  });
  return kept.length === 0 ? undefined : kept;
}

export function validateInsightsSearch(
  search: Partial<InsightsSearch> & SearchSchemaInput,
): InsightsSearch {
  return {
    tab: INSIGHTS_TABS.find((tab) => tab === search.tab) ?? DEFAULTS.tab,
    period:
      INSIGHTS_PERIODS.find((period) => period === search.period) ??
      DEFAULTS.period,
    repo: textOf(search.repo, CHOICE_LENGTH),
    member: textOf(search.member, CHOICE_LENGTH),
    level: SKILL_LEVELS.find((level) => level === search.level),
    caller: SKILL_CALLERS.find((caller) => caller === search.caller),
    search: textOf(search.search, INSIGHTS_SEARCH_LENGTH) ?? DEFAULTS.search,
    by: textOf(search.by, CHOICE_LENGTH),
    thenBy: textOf(search.thenBy, CHOICE_LENGTH),
    date: textOf(search.date, CHOICE_LENGTH),
    from: textOf(search.from, CHOICE_LENGTH),
    to: textOf(search.to, CHOICE_LENGTH),
    where: costsKeptIn(search.where),
    sort: textOf(search.sort, CHOICE_LENGTH),
    dir: textOf(search.dir, CHOICE_LENGTH),
  };
}
