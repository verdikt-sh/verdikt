import { Link } from "@tanstack/react-router";

import {
  ContextMenuItem,
  ContextMenuShortcut,
} from "~/components/ui/context-menu";
import {
  DropdownMenuItem,
  DropdownMenuShortcut,
} from "~/components/ui/dropdown-menu";
import type { FlowEntry, FlowEntryId } from "~/lib/flow-entries";
import { hostPlatform } from "~/lib/host";
import { shortcutText } from "~/lib/shortcut-keys";

type FlowEntryItemsProps = {
  menu: "dropdown" | "context";
  entries: readonly FlowEntry[];
  onRun: (id: FlowEntryId) => void;
};

const MENUS = {
  dropdown: { Item: DropdownMenuItem, Shortcut: DropdownMenuShortcut },
  context: { Item: ContextMenuItem, Shortcut: ContextMenuShortcut },
};

export function FlowEntryItems({ menu, entries, onRun }: FlowEntryItemsProps) {
  const { Item, Shortcut } = MENUS[menu];
  return entries.map((entry) => {
    const shortcut =
      entry.shortcut === null || hostPlatform === null ? null : (
        <Shortcut>{shortcutText(entry.shortcut, hostPlatform)}</Shortcut>
      );
    return entry.link === null ? (
      <Item
        key={entry.id}
        className="whitespace-nowrap"
        onSelect={() => {
          onRun(entry.id);
        }}
      >
        {entry.label}
        {shortcut}
      </Item>
    ) : (
      <Item key={entry.id} className="whitespace-nowrap" asChild>
        <Link {...entry.link}>
          {entry.label}
          {shortcut}
        </Link>
      </Item>
    );
  });
}
