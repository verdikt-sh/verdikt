import {
  keymapOf,
  type ShortcutId,
  type ShortcutChanges,
  SHORTCUTS,
} from "@repo/sdk/electron-bridge";
import { expect, it } from "vitest";

import { clearedShortcutsSource } from "~/features/command-menu/lib/cleared-shortcuts-source";

function rows(changes: ShortcutChanges, platform = "darwin"): ShortcutId[] {
  return clearedShortcutsSource({
    keymap: keymapOf(platform, changes),
  }).rows.map(({ id }) => id);
}

it("lists nothing while every shortcut has a chord", () => {
  expect(rows({})).toEqual([]);
  expect(clearedShortcutsSource({ keymap: null }).rows).toEqual([]);
});

it("lists the commands the user left without a chord, those the menu lists by themselves left out", () => {
  const editable = SHORTCUTS.filter((shortcut) => shortcut.editable);
  const cleared = Object.fromEntries(editable.map(({ id }) => [id, []]));

  expect(rows({ darwin: cleared })).toEqual([
    "find",
    "back",
    "forward",
    "toggle-sidebar",
    "toggle-right-panel",
    "answer-question",
    "open-file",
    "close-tab",
    "reopen-tab",
    "next-tab",
    "previous-tab",
    "show-file-full-page",
    "switch-view",
  ]);
  expect(rows({ darwin: cleared }, "linux")).toEqual([]);
});
