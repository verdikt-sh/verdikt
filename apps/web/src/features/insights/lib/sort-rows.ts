import type { CostDimension, CostRow } from "@repo/sdk";

import { isDateDimension } from "~/features/insights/lib/dimensions";

export const COST_COLUMNS = [
  "name",
  "top",
  "activity",
  "previous",
  "amount",
  "share",
] as const;

export type CostColumn = (typeof COST_COLUMNS)[number];

export type CostSort = { column: CostColumn; dir: "asc" | "desc" };

const BY_NAME = new Intl.Collator("en", { numeric: true });

function defaultSort(by: CostDimension): CostSort {
  if (isDateDimension(by)) {
    return { column: "name", dir: "desc" };
  }
  return by === "work"
    ? { column: "activity", dir: "asc" }
    : { column: "amount", dir: "desc" };
}

export function sortOf(by: CostDimension, chosen: CostSort | null): CostSort {
  return chosen ?? defaultSort(by);
}

export function firstDirection(
  column: CostColumn,
  by: CostDimension,
): CostSort["dir"] {
  return column === "name" && !isDateDimension(by) ? "asc" : "desc";
}

function valueOf(
  row: CostRow,
  { column, by }: { column: CostColumn; by: CostDimension },
): string | number | null {
  switch (column) {
    case "name":
      return isDateDimension(by) ? row.key : row.name;
    case "top":
      return row.top?.usd ?? null;
    case "activity":
      return by === "work" ? row.startedAt : row.lastActivityAt;
    case "previous":
      return row.previous?.usd ?? null;
    case "amount":
    case "share":
      return row.amount.usd;
  }
}

function compared(one: string | number, other: string | number): number {
  return typeof one === "number" && typeof other === "number"
    ? one - other
    : BY_NAME.compare(String(one), String(other));
}

export function sortedRows(
  rows: readonly CostRow[],
  { by, sort: { column, dir } }: { by: CostDimension; sort: CostSort },
): CostRow[] {
  const way = dir === "asc" ? 1 : -1;
  return rows.toSorted((one, other) => {
    if ((one.key === null) !== (other.key === null)) {
      return one.key === null ? 1 : -1;
    }
    const left = valueOf(one, { column, by });
    const right = valueOf(other, { column, by });
    if (left === null || right === null) {
      return left === right ? 0 : left === null ? 1 : -1;
    }
    const order = compared(left, right) * way;
    return order === 0 ? BY_NAME.compare(one.name, other.name) : order;
  });
}
