import type { StoredItem, StoredItemRef } from "@repo/sdk";

import { itemKey } from "~/features/settings/lib/stored-pages";

export type WiderPin = { key: string; text: string };

const UNKNOWN_TASK = "its task";

export function refOf({ kind, id }: StoredItemRef): StoredItemRef {
  return { kind, id };
}

export function pinsOf(items: readonly StoredItem[]): StoredItemRef[] {
  return [
    ...new Map(
      items.flatMap(({ pins }) => pins).map((pin) => [itemKey(pin), pin]),
    ).values(),
  ];
}

function textOf(
  pin: StoredItemRef,
  { item, task }: { item: StoredItem; task: string },
): string {
  if (item.kind === "member-documents") {
    return `every document of ${task}`;
  }
  const path = pin.id.slice(`${item.taskId ?? ""}:`.length);
  return pin.kind === "ignored-files" && pin.id !== item.taskId
    ? `${path} in ${task}`
    : `the whole worktree of ${task}`;
}

export function widerPins(items: readonly StoredItem[]): WiderPin[] {
  const wider = new Map<string, WiderPin>();
  for (const item of items) {
    for (const pin of item.pins) {
      const key = itemKey(pin);
      if (key !== itemKey(item)) {
        const task = item.taskTitle ?? UNKNOWN_TASK;
        wider.set(key, {
          key,
          text: textOf(pin, { item, task }),
        });
      }
    }
  }
  return [...wider.values()];
}

export function withoutPins(
  item: StoredItem,
  gone: ReadonlySet<string>,
): StoredItem {
  const pins = item.pins.filter((pin) => !gone.has(itemKey(pin)));
  return pins.length === item.pins.length
    ? item
    : { ...item, pins, isKept: pins.length > 0 };
}
