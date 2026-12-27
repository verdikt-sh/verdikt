import {
  decidedInMain,
  type Keymap,
  shortcutPressed,
} from "@repo/sdk/electron-bridge";

import { keyPressOf } from "~/lib/shortcut-keys";

export type TerminalKeys = {
  keymap(): Keymap;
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

function takenByApp(event: KeyboardEvent, keys: TerminalKeys): boolean {
  const keymap = keys.keymap();
  const pressed = shortcutPressed(keyPressOf(event), keymap);
  if (pressed === null) {
    return false;
  }
  if (pressed.shortcut.id === "copy-in-terminal") {
    if (event.type === "keydown") {
      event.preventDefault();
      keys.copy();
    }
    return true;
  }
  return decidedInMain(pressed, keymap);
}

export function keyHandler(
  keys: TerminalKeys,
): (event: KeyboardEvent) => boolean {
  return (event) => {
    if (event.type === "keydown" && event.key === "Tab") {
      event.preventDefault();
    }
    if (takenByApp(event, keys)) {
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
