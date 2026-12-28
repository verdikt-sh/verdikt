import type { CostDimension, CostFilter } from "@repo/sdk";

import type { CostPath } from "~/features/insights/lib/cost-rows";
import type { CostView } from "~/features/insights/lib/cost-view";
import { barPeriod, type BarSize, choiceOf, type Day } from "~/lib/cost-dates";

type Only = { view: Partial<CostView>; open: CostPath };

const BAR_SIZES: Partial<Record<CostDimension, BarSize>> = {
  day: "day",
  week: "week",
  month: "month",
};

function localMidnight(day: string): string {
  return new Date(`${day}T00:00:00`).toISOString();
}

export function onlyThis({ by, in: keys }: CostFilter, today: Day): Only {
  const alone = { by, thenBy: null, where: [], sort: null };
  const [key = null] = keys;
  const size = BAR_SIZES[by];
  const period =
    size === undefined || key === null
      ? null
      : barPeriod(localMidnight(key), size);
  return {
    open: [{ by, key }],
    view:
      period === null
        ? {
            ...alone,
            by: by === "task" ? "session" : by,
            where: [{ by, in: [...keys] }],
          }
        : { ...alone, date: choiceOf(period, today) },
  };
}
