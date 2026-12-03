import { SHORTCUTS } from "@repo/sdk/electron-bridge";

import { pressesShortcut } from "~/lib/shortcut-keys";

const HELD_BY_APP = SHORTCUTS.filter(
  (shortcut) => shortcut.route === "main" && shortcut.acts,
).map((shortcut) => shortcut.id);

export type TerminalSelection = { copy: () => void };

export function keyHandler(
  platform: string | null,
  selection: TerminalSelection,
): (event: KeyboardEvent) => boolean {
  return (event) => {
    if (event.type === "keydown" && event.key === "Tab") {
      event.preventDefault();
    }
    if (platform === null) {
      return true;
    }
    if (pressesShortcut(event, { id: "copy-in-terminal", platform })) {
      if (event.type === "keydown") {
        event.preventDefault();
        selection.copy();
      }
      return false;
    }
    return !HELD_BY_APP.some((id) => pressesShortcut(event, { id, platform }));
  };
}
