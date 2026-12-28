import type { CostDimension, CostFilter } from "@repo/sdk";

import {
  type OnlySome,
  shownDimension,
} from "~/features/insights/lib/dimensions";
import { COST_COLUMNS, type CostSort } from "~/features/insights/lib/sort-rows";
import {
  COST_DATE_PRESETS,
  type CostDateChoice,
  isDay,
} from "~/lib/cost-dates";
import type { InsightsSearch } from "~/lib/insights-search";

export type CostGrouping = {
  by: CostDimension;
  thenBy: CostDimension | null;
};

export type CostView = {
  by: CostDimension;
  thenBy: CostDimension | null;
  date: CostDateChoice;
  where: CostFilter[];
  sort: CostSort | null;
};

type CostSearch = Partial<
  Pick<
    InsightsSearch,
    "by" | "thenBy" | "date" | "from" | "to" | "where" | "sort" | "dir"
  >
>;

export const FIRST_GROUPING: CostGrouping = { by: "task", thenBy: null };

const DEFAULT_DATE: CostDateChoice = { date: "this-month" };

function dayIn(value: string | undefined): string | undefined {
  return value !== undefined && isDay(value) ? value : undefined;
}

function dateIn({ date, from, to }: CostSearch): CostDateChoice {
  if (date === "custom") {
    const first = dayIn(from);
    const last = dayIn(to);
    return first === undefined && last === undefined
      ? DEFAULT_DATE
      : { date: "custom", from: first, to: last };
  }
  const preset = COST_DATE_PRESETS.find((known) => known === date);
  return preset === undefined ? DEFAULT_DATE : { date: preset };
}

function filtersIn({ where }: CostSearch, shows: OnlySome): CostFilter[] {
  return (where ?? []).flatMap((filter) => {
    const by = shownDimension(filter.by, shows);
    return by === null ? [] : [{ by, in: filter.in }];
  });
}

function sortIn({ sort, dir }: CostSearch): CostSort | null {
  const column = COST_COLUMNS.find((known) => known === sort);
  return column === undefined
    ? null
    : { column, dir: dir === "asc" ? "asc" : "desc" };
}

export function groupingOf(
  grouping: { by?: unknown; thenBy?: unknown },
  shows: OnlySome,
): CostGrouping | null {
  const by = shownDimension(grouping.by, shows);
  const thenBy = shownDimension(grouping.thenBy, shows);
  return by === null ? null : { by, thenBy: thenBy === by ? null : thenBy };
}

export function costViewOf(
  search: CostSearch,
  { kept, shows }: { kept: CostGrouping; shows: OnlySome },
): CostView {
  return {
    ...(groupingOf(search, shows) ?? kept),
    date: dateIn(search),
    where: filtersIn(search, shows),
    sort: sortIn(search),
  };
}

export function costSearchOf({
  by,
  thenBy,
  date,
  where,
  sort,
}: Partial<CostView>): CostSearch {
  return {
    ...(by === undefined ? {} : { by, thenBy: thenBy ?? undefined }),
    ...(date === undefined
      ? {}
      : { date: date.date, from: date.from, to: date.to }),
    ...(where === undefined
      ? {}
      : { where: where.length === 0 ? undefined : where }),
    ...(sort === undefined ? {} : { sort: sort?.column, dir: sort?.dir }),
  };
}
