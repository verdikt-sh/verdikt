import { SHORTCUTS } from "@repo/sdk/electron-bridge";

import { pressesShortcut } from "~/lib/shortcut-keys";

const HELD_BY_APP = SHORTCUTS.filter(
  (shortcut) => shortcut.route === "main" && shortcut.acts,
).map((shortcut) => shortcut.id);

export function keyHandler(
  platform: string | null,
): (event: KeyboardEvent) => boolean {
  return (event) => {
    if (event.type === "keydown" && event.key === "Tab") {
      event.preventDefault();
    }
    return (
      platform === null ||
      !HELD_BY_APP.some((id) => pressesShortcut(event, { id, platform }))
    );
  };
}
