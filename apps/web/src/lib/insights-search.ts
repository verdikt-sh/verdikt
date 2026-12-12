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
  "overview",
  "skills",
  "frictions",
  "conversations",
  "comments",
  "load",
  "storage",
] as const;

export type InsightsTab = (typeof INSIGHTS_TABS)[number];

export type InsightsSearch = {
  tab: InsightsTab;
  period: InsightsPeriod;
  repo?: string | undefined;
  member?: string | undefined;
  level?: InsightsSkillLevel | undefined;
  caller?: InsightsSkillCaller | undefined;
  search: string;
};

export const INSIGHTS_SEARCH_LENGTH = 200;

const CHOICE_LENGTH = 500;

const DEFAULTS = {
  tab: "overview",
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
  };
}
