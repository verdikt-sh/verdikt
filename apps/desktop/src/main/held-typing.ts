import type { KeyInput } from "./shortcut-matcher.js";

type ReplayModifier = "shift" | "control" | "alt" | "meta" | "isautorepeat";

export type ReplayedKey = {
  type: "keyDown" | "char" | "keyUp";
  keyCode: string;
  modifiers: ReplayModifier[];
};

const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "CapsLock",
  "Fn",
]);

const RENAMED_KEYS: Readonly<Record<string, string>> = {
  " ": "Space",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  "+": "Plus",
};

const UNSENDABLE_KEYS = new Set(["Dead", "Unidentified", "Process"]);

export function isModifierKey(input: KeyInput): boolean {
  return MODIFIER_KEYS.has(input.key);
}

function modifiersOf(input: KeyInput): ReplayModifier[] {
  const modifiers: ReplayModifier[] = [];
  if (input.shift) {
    modifiers.push("shift");
  }
  if (input.control) {
    modifiers.push("control");
  }
  if (input.alt) {
    modifiers.push("alt");
  }
  if (input.meta) {
    modifiers.push("meta");
  }
  if (input.isAutoRepeat) {
    modifiers.push("isautorepeat");
  }
  return modifiers;
}

function typesText(input: KeyInput): boolean {
  return [...input.key].length === 1 && !input.meta && !input.control;
}

export function replayOf(input: KeyInput): ReplayedKey[] {
  if (isModifierKey(input) || UNSENDABLE_KEYS.has(input.key)) {
    return [];
  }
  const keyCode = RENAMED_KEYS[input.key] ?? input.key;
  const modifiers = modifiersOf(input);
  if (input.type === "keyUp") {
    return [{ type: "keyUp", keyCode, modifiers }];
  }
  const down: ReplayedKey = { type: "keyDown", keyCode, modifiers };
  return typesText(input)
    ? [down, { type: "char", keyCode: input.key, modifiers }]
    : [down];
}
