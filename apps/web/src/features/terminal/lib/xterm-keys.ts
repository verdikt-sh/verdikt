import { SHORTCUTS } from "@repo/sdk/electron-bridge";

import { pressesShortcut } from "~/lib/shortcut-keys";

const HELD_BY_APP = SHORTCUTS.filter(
  (shortcut) => shortcut.route === "main" && shortcut.acts,
).map((shortcut) => shortcut.id);

export type TerminalKeys = {
  copy(): void;
  shiftEnter(): string | null;
  send(data: string): void;
};

function pressesShiftEnter(event: KeyboardEvent): boolean {
  return (
    event.key === "Enter" &&
    event.shiftKey &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.isComposing
  );
}

function takenByApp(
  event: KeyboardEvent,
  { platform, keys }: { platform: string; keys: TerminalKeys },
): boolean {
  if (pressesShortcut(event, { id: "copy-in-terminal", platform })) {
    if (event.type === "keydown") {
      event.preventDefault();
      keys.copy();
    }
    return true;
  }
  return HELD_BY_APP.some((id) => pressesShortcut(event, { id, platform }));
}

export function keyHandler(
  platform: string | null,
  keys: TerminalKeys,
): (event: KeyboardEvent) => boolean {
  return (event) => {
    if (event.type === "keydown" && event.key === "Tab") {
      event.preventDefault();
    }
    if (platform !== null && takenByApp(event, { platform, keys })) {
      return false;
    }
    const sequence = pressesShiftEnter(event) ? keys.shiftEnter() : null;
    if (sequence === null) {
      return true;
    }
    if (event.type === "keydown") {
      event.preventDefault();
      keys.send(sequence);
    }
    return event.type === "keyup";
  };
}
