import type { RunnerPlace } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { objectNamed } from "@repo/host/command/object-names";
import type { InsightsFilterChoices, InsightsPeriod } from "@repo/sdk";

export interface FilterOptions {
  readonly period: string | null;
  readonly repo?: string | null;
  readonly member?: string | null;
}

export interface FiltersGiven {
  readonly orgId: string;
  readonly period: InsightsPeriod;
  readonly repo: string | null;
  readonly member: string | null;
}

const PERIODS = ["7d", "30d", "90d", "1y"] as const;
const CHOICES = "verdikt insights overview --filters";

export function periodOf(asked: string | null): InsightsPeriod {
  const found = PERIODS.find((period) => period === (asked ?? "30d"));
  if (found === undefined) {
    throw mistyped(`--period takes one of ${PERIODS.join(", ")}.`, CHOICES);
  }
  return found;
}

function repoIn({ repos }: InsightsFilterChoices, word: string): string {
  return objectNamed(word, {
    kind: "repo",
    list: CHOICES,
    objects: repos.map((repo) => ({
      id: repo,
      title: repo,
      also: [repo.split("/").at(-1) ?? repo],
    })),
  }).id;
}

function memberIn({ members }: InsightsFilterChoices, word: string): string {
  return objectNamed(word, {
    kind: "member",
    list: CHOICES,
    objects: members.map(({ id, name }) => ({ id, title: name })),
  }).id;
}

export async function insightsFilters(
  at: RunnerPlace,
  {
    organization,
    options: { period, repo = null, member = null },
  }: { organization: string | null; options: FilterOptions },
): Promise<FiltersGiven> {
  const { id: orgId } = await at.names.organization(organization);
  const given = { orgId, period: periodOf(period), repo: null, member: null };
  if (repo === null && member === null) {
    return given;
  }
  const choices = await at.host.insights.filters({ orgId });
  return {
    ...given,
    repo: repo === null ? null : repoIn(choices, repo),
    member: member === null ? null : memberIn(choices, member),
  };
}
