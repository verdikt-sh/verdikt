import type { DeviceKind, StoredItem } from "@repo/sdk";

import { itemKey } from "~/features/settings/lib/stored-pages";

export type StoredSelection =
  | { mode: "only"; items: ReadonlyMap<string, StoredItem> }
  | { mode: "all-but"; left: ReadonlyMap<string, StoredItem> };

type Listed = {
  items: readonly StoredItem[];
  total: number;
  hasMore: boolean;
};

export const NOTHING_PICKED: StoredSelection = {
  mode: "only",
  items: new Map(),
};

export const ALL_PICKED: StoredSelection = {
  mode: "all-but",
  left: new Map(),
};

const KEPT_BY_HAND: ReadonlySet<DeviceKind> = new Set(["load", "worktrees"]);

export function isPickable(
  { kind, where, pins, isHeldOpen }: StoredItem,
  unremovable: ReadonlySet<DeviceKind>,
): boolean {
  return (
    where === "server" ||
    pins.length > 0 ||
    (!isHeldOpen && (!unremovable.has(kind) || KEPT_BY_HAND.has(kind)))
  );
}

export function isPicked(
  selection: StoredSelection,
  item: StoredItem,
): boolean {
  const key = itemKey(item);
  return selection.mode === "only"
    ? selection.items.has(key)
    : !selection.left.has(key);
}

export function withPicked(
  selection: StoredSelection,
  { items, picked }: { items: readonly StoredItem[]; picked: boolean },
): StoredSelection {
  if (selection.mode === "only") {
    const kept = new Map(selection.items);
    for (const item of items) {
      if (picked) {
        kept.set(itemKey(item), item);
      } else {
        kept.delete(itemKey(item));
      }
    }
    return { mode: "only", items: kept };
  }
  const left = new Map(selection.left);
  for (const item of items) {
    if (picked) {
      left.delete(itemKey(item));
    } else {
      left.set(itemKey(item), item);
    }
  }
  return { mode: "all-but", left };
}

export function pickedItems(
  selection: StoredSelection,
  { items, hasMore }: Listed,
): StoredItem[] {
  if (selection.mode === "all-but") {
    return items.filter((item) => isPicked(selection, item));
  }
  if (selection.items.size === 0) {
    return [];
  }
  const listed = new Map(items.map((item) => [itemKey(item), item]));
  return [...selection.items].flatMap(([key, item]) => {
    const fresh = listed.get(key) ?? (hasMore ? item : null);
    return fresh === null ? [] : [fresh];
  });
}

export function allPickedState(
  selection: StoredSelection,
  listed: Listed,
): boolean | "indeterminate" {
  const left =
    selection.mode === "all-but"
      ? selection.left.size
      : listed.total - pickedItems(selection, listed).length;
  if (left === 0) {
    return listed.total > 0;
  }
  return left >= listed.total ? false : "indeterminate";
}
