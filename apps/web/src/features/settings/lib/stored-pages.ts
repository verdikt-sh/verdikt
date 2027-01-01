import type { StoredItem, StoredItemRef, StoredItemsPage } from "@repo/sdk";

export type StoredGroup = StoredItemsPage["groups"][number];

export type StoredRow =
  | { type: "group"; group: StoredGroup }
  | { type: "item"; item: StoredItem }
  | { type: "more"; loaded: number };

type PagesRead = {
  pages: readonly StoredItemsPage[];
  hasMore: boolean;
};

type Placed = { item: StoredItem; group: number };

export function itemKey({ kind, id }: StoredItemRef): string {
  return `${kind}:${id}`;
}

export function rowKeyOf(row: StoredRow): string {
  switch (row.type) {
    case "group":
      return `group:${row.group.key}`;
    case "item":
      return itemKey(row.item);
    case "more":
      return "more";
    default:
      return row satisfies never;
  }
}

function placedItems(pages: readonly StoredItemsPage[]): Placed[] {
  const groups = pages[0]?.groups ?? [];
  let group = 0;
  let left = groups[0]?.count ?? 0;
  return pages
    .flatMap(({ items }) => items)
    .map((item) => {
      while (left === 0 && group < groups.length - 1) {
        group += 1;
        left = groups[group]?.count ?? 0;
      }
      left -= 1;
      return { item, group };
    });
}

export function rowsOf({ pages, hasMore }: PagesRead): StoredRow[] {
  const groups = pages[0]?.groups ?? [];
  const placed = placedItems(pages);
  const rows: StoredRow[] = [];
  let shown = -1;
  for (const { item, group } of placed) {
    const head = groups[group];
    if (group !== shown && head !== undefined) {
      rows.push({ type: "group", group: head });
      shown = group;
    }
    rows.push({ type: "item", item });
  }
  return hasMore ? [...rows, { type: "more", loaded: placed.length }] : rows;
}

function minus(
  size: { bytes: number; count: number },
  items: readonly StoredItem[],
): { bytes: number; count: number } {
  return {
    bytes: Math.max(
      0,
      items.reduce((bytes, item) => bytes - item.bytes, size.bytes),
    ),
    count: Math.max(0, size.count - items.length),
  };
}

export function changedPages<Page extends StoredItemsPage>(
  pages: readonly Page[],
  change: (item: StoredItem) => StoredItem | null,
): Page[] {
  const [first] = pages;
  if (first === undefined) {
    return [];
  }
  const gone = placedItems(pages).filter(({ item }) => change(item) === null);
  const goneFrom = (group: number): StoredItem[] =>
    gone.filter((placed) => placed.group === group).map(({ item }) => item);
  const groups = first.groups.map((group, at) => ({
    ...group,
    ...minus(group, goneFrom(at)),
  }));
  const total = minus(
    first.total,
    gone.map(({ item }) => item),
  );
  return pages.map((page) => ({
    ...page,
    groups,
    total,
    items: page.items.flatMap((item) => {
      const changed = change(item);
      return changed === null ? [] : [changed];
    }),
  }));
}

export function itemsBetween(
  rows: readonly StoredRow[],
  { from, to }: { from: string | null; to: StoredItem },
): StoredItem[] {
  if (from === null) {
    return [to];
  }
  const items = rows.flatMap((row) => (row.type === "item" ? [row.item] : []));
  const start = items.findIndex((item) => itemKey(item) === from);
  const end = items.indexOf(to);
  return start === -1 || end === -1
    ? [to]
    : items.slice(Math.min(start, end), Math.max(start, end) + 1);
}
