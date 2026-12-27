import {
  type Keymap,
  type KeyPress,
  type PressedShortcut,
  shortcutPressed,
} from "@repo/sdk/electron-bridge";

export type KeyInput = {
  type: string;
  key: string;
  code: string;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  control: boolean;
  isAutoRepeat: boolean;
  isComposing: boolean;
};

export function pressOf(input: KeyInput): KeyPress {
  return {
    key: input.key,
    code: input.code,
    meta: input.meta,
    alt: input.alt,
    shift: input.shift,
    ctrl: input.control,
  };
}

export function matchShortcut(
  input: KeyInput,
  keymap: Keymap,
): PressedShortcut | null {
  return shortcutPressed(pressOf(input), keymap);
}
