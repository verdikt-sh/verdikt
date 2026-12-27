import type { CostScope } from "@repo/sdk";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";

import {
  type CostGrouping,
  costSearchOf,
  type CostView,
  costViewOf,
  FIRST_GROUPING,
  groupingOf,
} from "~/features/insights/lib/cost-view";
import type { OnlySome } from "~/features/insights/lib/dimensions";

export type ChangeView = (change: Partial<CostView>) => void;

const STORAGE_KEY = "verdikt:cost-groupings";

function readKept(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "{}",
    );
    return typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
  } catch {
    return {};
  }
}

function keptGrouping(space: string, shows: OnlySome): CostGrouping {
  const kept = readKept()[space];
  return typeof kept === "object" && kept !== null
    ? (groupingOf(kept, shows) ?? FIRST_GROUPING)
    : FIRST_GROUPING;
}

function keepGrouping(space: string, grouping: CostGrouping): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...readKept(), [space]: grouping }),
    );
  } catch {
    return;
  }
}

export function useCostView(
  space: CostScope["space"],
  shows: OnlySome,
): { view: CostView; change: ChangeView } {
  const navigate = useNavigate();
  const search = useSearch({ from: "/_app/insights" });
  const place = space.kind === "mine" ? "mine" : space.orgId;
  const [kept] = useState(() => keptGrouping(place, shows));
  const view = costViewOf(search, { kept, shows });
  return {
    view,
    change: (next) => {
      const { by, thenBy } = { ...view, ...next };
      if (next.by !== undefined || next.thenBy !== undefined) {
        keepGrouping(place, { by, thenBy });
      }
      void navigate({
        from: "/insights",
        to: "/insights",
        search: (known) => ({
          ...known,
          ...costSearchOf({ ...next, by, thenBy }),
        }),
        replace: true,
      });
    },
  };
}
