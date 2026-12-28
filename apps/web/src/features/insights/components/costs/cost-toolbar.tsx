import "~/features/insights/components/costs/cost-pickers.css";
import type { CostDimension } from "@repo/sdk";
import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  AddFilter,
  CostFilterChips,
} from "~/features/insights/components/costs/cost-filters";
import { DateFilter } from "~/features/insights/components/costs/date-filter";
import { DimensionPicker } from "~/features/insights/components/costs/dimension-picker";
import type { ChangeView } from "~/features/insights/hooks/use-cost-view";
import type { CostView } from "~/features/insights/lib/cost-view";
import {
  type DimensionGroups,
  withFilter,
  withoutFilter,
} from "~/features/insights/lib/dimensions";
import {
  type Dimensions,
  filterText,
  valuesOf,
} from "~/features/insights/lib/filter-text";
import { useFocusAfterRemoval } from "~/hooks/use-focus-after-removal";
import type { Day } from "~/lib/cost-dates";

type CostToolbarProps = {
  view: CostView;
  today: Day;
  countedSince: Day | null;
  groups: DimensionGroups;
  dimensions: Dimensions;
  showsMembers: boolean;
  onChange: ChangeView;
};

const EVERYONE = "everyone";

export function CostToolbar({
  view: { by, thenBy, date, where },
  today,
  countedSince,
  groups,
  dimensions,
  showsMembers,
  onChange,
}: CostToolbarProps) {
  const chips = showsMembers ? withoutFilter(where, "member") : where;
  const { area, removing } = useFocusAfterRemoval(
    chips.map((chip) => ({ key: chip.by })),
  );
  const [setAside, setSetAside] = useState<CostDimension | null>(null);
  const groupBy = (next: CostDimension) => {
    const second = thenBy ?? setAside;
    const isTaken = second === next;
    setSetAside(isTaken ? second : null);
    onChange({ by: next, thenBy: isTaken ? null : second });
  };
  const thenGroupBy = (next: CostDimension | null) => {
    setSetAside(null);
    onChange({ thenBy: next });
  };
  const changeFilters = (next: CostView["where"]) => {
    onChange({ where: next });
  };
  return (
    <div ref={area} className="flex min-w-0 flex-col gap-2 @5xl:items-end">
      <div className="flex flex-wrap items-center gap-1.5">
        <DateFilter
          choice={date}
          today={today}
          countedSince={countedSince}
          onChoose={(next) => {
            onChange({ date: next });
          }}
        />
        <DimensionPicker
          label="Group by"
          chosen={by}
          groups={groups}
          onChoose={groupBy}
        />
        <DimensionPicker
          label="then"
          chosen={thenBy}
          groups={groups}
          without={by}
          onChoose={thenGroupBy}
          onChooseNothing={() => {
            thenGroupBy(null);
          }}
        />
        {showsMembers && (
          <MemberPicker
            filters={where}
            dimensions={dimensions}
            onChange={changeFilters}
          />
        )}
        <AddFilter
          filters={where}
          dimensions={
            showsMembers
              ? dimensions.filter((known) => known.by !== "member")
              : dimensions
          }
          onChange={changeFilters}
        />
      </div>
      {chips.length > 0 && (
        <CostFilterChips
          shown={chips}
          filters={where}
          dimensions={dimensions}
          onRemoving={removing}
          onChange={changeFilters}
        />
      )}
    </div>
  );
}

function MemberPicker({
  filters,
  dimensions,
  onChange,
}: {
  filters: CostView["where"];
  dimensions: Dimensions;
  onChange: (filters: CostView["where"]) => void;
}) {
  const chosen = filters.find(({ by }) => by === "member") ?? null;
  const [only = null, ...others] = chosen?.in ?? [];
  const known = valuesOf(dimensions, "member").flatMap(({ key, name }) =>
    key === null ? [] : [{ key, name }],
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="max-w-40">
          <span className="text-muted-foreground">Member</span>
          <span className="truncate">
            {chosen === null ? "Everyone" : filterText(chosen, dimensions)}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="text-muted-foreground"
            data-icon="inline-end"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-40">
        <DropdownMenuRadioGroup
          value={others.length === 0 ? (only ?? EVERYONE) : ""}
          onValueChange={(value) => {
            onChange(
              value === EVERYONE
                ? withoutFilter(filters, "member")
                : withFilter(filters, { by: "member", in: [value] }),
            );
          }}
        >
          <DropdownMenuRadioItem value={EVERYONE}>
            Everyone
          </DropdownMenuRadioItem>
          {known.map(({ key, name }) => (
            <DropdownMenuRadioItem key={key} value={key}>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
