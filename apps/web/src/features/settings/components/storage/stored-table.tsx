import type { StoredItem } from "@repo/sdk";
import { ArrowDown } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { VirtualList } from "~/components/virtual-list";
import {
  columnsOf,
  GroupRow,
  ItemRow,
  MoreRow,
} from "~/features/settings/components/storage/stored-row";
import { kindText, taskText } from "~/features/settings/lib/stored-item-words";
import {
  itemKey,
  itemsBetween,
  rowKeyOf,
  type StoredGroup,
  type StoredRow,
} from "~/features/settings/lib/stored-pages";
import { useWidthAtLeast } from "~/hooks/use-width-at-least";
import { cn } from "~/lib/cn";
import type { BrowseGrouping, BrowseSort } from "~/lib/storage-search";

const ITEM_HEIGHT = 37;

const NARROW_ITEM_HEIGHT = 53;

const WIDE_ENOUGH = 800;

const GROUP_HEIGHT = 45;

type StoredTableProps = {
  rows: readonly StoredRow[];
  total: number;
  group: BrowseGrouping;
  sort: BrowseSort;
  now: number;
  allPicked: boolean | "indeterminate";
  hasFailed: boolean;
  isOfBefore: boolean;
  canPick: (item: StoredItem) => boolean;
  isPicked: (item: StoredItem) => boolean;
  nameOfGroup: (group: StoredGroup) => string;
  whereOf: (item: StoredItem) => string;
  onSort: (sort: BrowseSort) => void;
  onPickAll: (picked: boolean) => void;
  onPick: (items: readonly StoredItem[], picked: boolean) => void;
  onMore: () => void;
};

type SortButtonProps = {
  sort: BrowseSort;
  label: string;
  sorted: BrowseSort;
  isPressed?: boolean;
  onSort: (sort: BrowseSort) => void;
};

type SortHeadProps = Omit<SortButtonProps, "isPressed"> & {
  className?: string;
};

function SortButton({
  sort,
  label,
  sorted,
  isPressed,
  onSort,
}: SortButtonProps) {
  return (
    <Button
      variant="table-sort"
      size="inline"
      aria-pressed={isPressed}
      onClick={() => {
        onSort(sort);
      }}
    >
      {label}
      {sort === sorted ? (
        <ArrowDown aria-hidden="true" className="size-3" />
      ) : null}
    </Button>
  );
}

function SortHead({ className, ...button }: SortHeadProps) {
  const isSorted = button.sort === button.sorted;
  return (
    <div
      role="columnheader"
      aria-sort={isSorted ? "descending" : undefined}
      className={className}
    >
      <SortButton {...button} />
    </div>
  );
}

function heightOf(
  row: StoredRow,
  { total, itemHeight }: { total: number; itemHeight: number },
): number {
  switch (row.type) {
    case "group":
      return GROUP_HEIGHT;
    case "item":
      return itemHeight;
    case "more":
      return itemHeight * Math.max(1, total - row.loaded);
    default:
      return row satisfies never;
  }
}

export function StoredTable({
  rows,
  total,
  group,
  sort,
  now,
  allPicked,
  hasFailed,
  isOfBefore,
  canPick,
  isPicked,
  nameOfGroup,
  whereOf,
  onSort,
  onPickAll,
  onPick,
  onMore,
}: StoredTableProps) {
  const [scrollParent, setScrollParent] = useState<HTMLElement | null>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const isNarrow = !useWidthAtLeast(scroller, WIDE_ENOUGH) && scroller !== null;
  const itemHeight = isNarrow ? NARROW_ITEM_HEIGHT : ITEM_HEIGHT;
  const columns = columnsOf(isNarrow);
  const [focused, setFocused] = useState<string | null>(null);
  const lastPicked = useRef<string | null>(null);

  const contentOf = (row: StoredRow): ReactNode => {
    switch (row.type) {
      case "group":
        return (
          <GroupRow
            name={nameOfGroup(row.group)}
            bytes={row.group.bytes}
            isNarrow={isNarrow}
          />
        );
      case "item": {
        const { item } = row;
        return (
          <ItemRow
            item={item}
            canPick={canPick(item)}
            isPicked={isPicked(item)}
            what={group === "task" ? kindText(item) : taskText(item)}
            where={whereOf(item)}
            now={now}
            isNarrow={isNarrow}
            onPick={(picked, extend) => {
              const from = extend ? lastPicked.current : null;
              onPick(
                itemsBetween(rows, { from, to: item }).filter(canPick),
                picked,
              );
              lastPicked.current = itemKey(item);
            }}
          />
        );
      }
      case "more":
        return <MoreRow hasFailed={hasFailed} onMore={onMore} />;
      default:
        return row satisfies never;
    }
  };

  return (
    <div
      ref={(element) => {
        setScroller(element);
        setScrollParent(
          element?.closest<HTMLElement>("[data-opens-at-top]") ?? null,
        );
      }}
      className="overflow-x-auto overflow-y-hidden"
    >
      <div
        role="table"
        aria-label="Stored items"
        aria-rowcount={total}
        aria-busy={isOfBefore}
        className={cn("group/table", isNarrow ? "min-w-145" : "min-w-200")}
      >
        <div role="rowgroup">
          <div
            role="row"
            className={cn(
              columns,
              "h-9 text-item-detail-muted font-medium whitespace-nowrap",
            )}
          >
            <div role="columnheader" className="flex">
              <Checkbox
                aria-label="Select all"
                checked={allPicked}
                onCheckedChange={(picked) => {
                  onPickAll(picked === true);
                }}
              />
            </div>
            <div role="columnheader" className="flex gap-3">
              Item
              {isNarrow ? (
                <>
                  <SortButton
                    sort="size"
                    label="Size"
                    sorted={sort}
                    isPressed={sort === "size"}
                    onSort={onSort}
                  />
                  <SortButton
                    sort="used"
                    label="Last used"
                    sorted={sort}
                    isPressed={sort === "used"}
                    onSort={onSort}
                  />
                </>
              ) : null}
            </div>
            <div role="columnheader">{group === "task" ? "Kind" : "Task"}</div>
            <div role="columnheader">Where</div>
            {isNarrow ? null : (
              <>
                <SortHead
                  sort="used"
                  label="Last used"
                  sorted={sort}
                  onSort={onSort}
                />
                <SortHead
                  sort="size"
                  label="Size"
                  sorted={sort}
                  className="text-right"
                  onSort={onSort}
                />
              </>
            )}
          </div>
        </div>
        <VirtualList
          role="rowgroup"
          rows={rows}
          rowKey={rowKeyOf}
          rowHeight={(row) => heightOf(row, { total, itemHeight })}
          keepMounted={focused === null ? [] : [focused]}
          keepVisible={null}
          scrollParent={scrollParent}
          renderRow={(row) => (
            <div
              className="h-full group-aria-busy/table:opacity-65"
              onFocus={() => {
                setFocused(rowKeyOf(row));
              }}
              onBlur={() => {
                setFocused(null);
              }}
            >
              {contentOf(row)}
            </div>
          )}
        />
      </div>
    </div>
  );
}
