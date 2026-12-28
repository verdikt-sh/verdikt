import {
  bindingsIn,
  bindingsOn,
  type Keymap,
  type ShortcutId,
  SHORTCUTS,
} from "@repo/sdk/electron-bridge";
import { Keyboard } from "lucide-react";

import {
  fixedSource,
  type MenuContext,
  type Source,
} from "~/features/command-menu/lib/sources";

type ShortcutRow = (typeof SHORTCUTS)[number];

const LISTED_ELSEWHERE: ReadonlySet<ShortcutId> = new Set([
  "command-menu",
  "settings",
  "new-task",
  "open-in-editor",
  "open-in-finder",
  "copy-contents",
  "copy-path",
  "label-task",
  "next-flow-step",
  "toggle-flow-graph",
]);

const NO_ROWS: readonly ShortcutRow[] = [];

function clearedIn(keymap: Keymap): readonly ShortcutRow[] {
  return SHORTCUTS.filter(
    (shortcut) =>
      shortcut.editable &&
      !LISTED_ELSEWHERE.has(shortcut.id) &&
      bindingsOn(shortcut, keymap.platform).length > 0 &&
      bindingsIn(keymap, shortcut.id).length === 0,
  );
}

export function clearedShortcutsSource({
  keymap,
}: Pick<MenuContext, "keymap">): Source<ShortcutRow> {
  return fixedSource({
    heading: "Without a shortcut",
    rows: keymap === null ? NO_ROWS : clearedIn(keymap),
    resting: NO_ROWS,
    candidate: ({ label }) => ({ name: label, context: null }),
    present: ({ row, nameMarks }) => ({
      id: `shortcut:${row.id}`,
      icon: Keyboard,
      name: { text: row.label, marks: nameMarks },
      context: null,
      end: null,
      disabled: false,
      faded: false,
      run: ({ fireShortcut }) => fireShortcut(row.id),
    }),
  });
}
