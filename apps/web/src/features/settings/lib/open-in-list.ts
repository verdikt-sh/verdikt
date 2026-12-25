import {
  type CustomCommandItem,
  customCommandItemSchema,
  type OpenInItem,
} from "@repo/sdk/open-in";

import { arrangeById } from "~/lib/item-order";

export type CommandDraft = { name: string; command: string };

export type OpenInChange =
  | { kind: "reorder"; order: string[] }
  | { kind: "toggle-hidden"; id: string }
  | { kind: "add"; command: CustomCommandItem }
  | { kind: "edit"; command: CustomCommandItem }
  | { kind: "remove"; id: string }
  | { kind: "restore"; command: CustomCommandItem; at: number };

const commandDraftSchema = customCommandItemSchema.pick({
  name: true,
  command: true,
});

function toggleHidden(items: OpenInItem[], id: string): OpenInItem[] {
  return items.map((item) =>
    item.id === id && item.kind !== "command"
      ? { ...item, hidden: !item.hidden }
      : item,
  );
}

function replaceCommand(
  items: OpenInItem[],
  command: CustomCommandItem,
): OpenInItem[] {
  return items.map((item) =>
    item.id === command.id && item.kind === "command" ? command : item,
  );
}

function restoreAt(
  items: OpenInItem[],
  { item, at }: { item: OpenInItem; at: number },
): OpenInItem[] {
  return items.some((known) => known.id === item.id)
    ? items
    : items.toSpliced(Math.min(at, items.length), 0, item);
}

function restoreFrom(
  items: OpenInItem[],
  { before, id }: { before: OpenInItem[]; id: string },
): OpenInItem[] {
  const at = before.findIndex((item) => item.id === id);
  const removed = before[at];
  return removed === undefined
    ? items
    : restoreAt(items, { item: removed, at });
}

export function readCommandDraft(draft: CommandDraft): CommandDraft | null {
  const read = commandDraftSchema.safeParse(draft);
  return read.success ? read.data : null;
}

export function applyOpenInChange(
  items: OpenInItem[],
  change: OpenInChange,
): OpenInItem[] {
  switch (change.kind) {
    case "reorder": {
      return arrangeById(items, change.order);
    }
    case "toggle-hidden": {
      return toggleHidden(items, change.id);
    }
    case "add": {
      return items.some((item) => item.id === change.command.id)
        ? items
        : [...items, change.command];
    }
    case "edit": {
      return replaceCommand(items, change.command);
    }
    case "remove": {
      return items.filter(
        (item) => item.id !== change.id || item.kind !== "command",
      );
    }
    case "restore": {
      return restoreAt(items, { item: change.command, at: change.at });
    }
  }
}

export function undoOpenInChange(
  items: OpenInItem[],
  { change, before }: { change: OpenInChange; before: OpenInItem[] },
): OpenInItem[] {
  switch (change.kind) {
    case "reorder": {
      return arrangeById(
        items,
        before.map((item) => item.id),
      );
    }
    case "toggle-hidden": {
      return toggleHidden(items, change.id);
    }
    case "add": {
      return items.filter((item) => item.id !== change.command.id);
    }
    case "edit": {
      const previous = before.find((item) => item.id === change.command.id);
      return previous?.kind === "command"
        ? replaceCommand(items, previous)
        : items;
    }
    case "remove": {
      return restoreFrom(items, { before, id: change.id });
    }
    case "restore": {
      return items.filter((item) => item.id !== change.command.id);
    }
  }
}
