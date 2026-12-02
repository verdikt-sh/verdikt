import { SHORTCUTS } from "@repo/sdk/electron-bridge";

import { pressesShortcut } from "~/lib/shortcut-keys";

const HELD_BY_APP = SHORTCUTS.filter(
  (shortcut) => shortcut.route === "main" && shortcut.acts,
).map((shortcut) => shortcut.id);

export type ShiftEnter = {
  sequence(): string | null;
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

export function keyHandler(
  platform: string | null,
  shiftEnter: ShiftEnter,
): (event: KeyboardEvent) => boolean {
  return (event) => {
    if (event.type === "keydown" && event.key === "Tab") {
      event.preventDefault();
    }
    if (
      platform !== null &&
      HELD_BY_APP.some((id) => pressesShortcut(event, { id, platform }))
    ) {
      return false;
    }
    const sequence = pressesShiftEnter(event) ? shiftEnter.sequence() : null;
    if (sequence === null) {
      return true;
    }
    if (event.type === "keydown") {
      event.preventDefault();
      shiftEnter.send(sequence);
    }
    return event.type === "keyup";
  };
}
