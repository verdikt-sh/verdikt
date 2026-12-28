import {
  isDefaultChord,
  type KeyPress,
  placeOf,
  type ShortcutBinding,
} from "@repo/sdk/electron-bridge";

type Modifier = "meta" | "ctrl" | "alt" | "shift";

const MODIFIERS: ReadonlyMap<string, Modifier> = new Map([
  ["cmd", "meta"],
  ["command", "meta"],
  ["super", "meta"],
  ["ctrl", "ctrl"],
  ["control", "ctrl"],
  ["alt", "alt"],
  ["option", "alt"],
  ["shift", "shift"],
]);
const KEYS: ReadonlyMap<string, string> = new Map([
  ["up", "ArrowUp"],
  ["down", "ArrowDown"],
  ["left", "ArrowLeft"],
  ["right", "ArrowRight"],
  ["return", "Enter"],
  ...[
    "Enter",
    "Tab",
    "Space",
    "Backspace",
    "Delete",
    "Home",
    "End",
    "PageUp",
    "PageDown",
    ...Array.from({ length: 12 }, (_, index) => `F${String(index + 1)}`),
  ].map((key) => [key.toLowerCase(), key] as const),
]);

export function pressTyped(text: string): KeyPress | null {
  const words = text.trim().toLowerCase().split("+");
  const typed = words.at(-1) === "" ? "+" : (words.pop() ?? "");
  const held = words.filter((word) => word !== "");
  const modifiers = held.map((word) => MODIFIERS.get(word));
  const key = KEYS.get(typed) ?? typed;
  const code = placeOf(key);
  if (code === null || modifiers.includes(undefined)) {
    return null;
  }
  return {
    key,
    code,
    meta: modifiers.includes("meta"),
    ctrl: modifiers.includes("ctrl"),
    alt: modifiers.includes("alt"),
    shift: modifiers.includes("shift"),
  };
}

export function keysSaid(
  { key, meta, ctrl, alt, shift }: ShortcutBinding,
  platform: string,
): string {
  return [
    ...(ctrl ? ["ctrl"] : []),
    ...(alt ? ["alt"] : []),
    ...(shift ? ["shift"] : []),
    ...(meta ? [platform === "darwin" ? "cmd" : "super"] : []),
    key.replace(/^Arrow/u, "").toLowerCase(),
  ].join("+");
}

export function areDefaultKeys(
  bindings: readonly ShortcutBinding[],
  defaults: readonly ShortcutBinding[],
): boolean {
  return (
    bindings.length === defaults.length &&
    bindings.every((binding, at) => {
      const original = defaults[at];
      return original !== undefined && isDefaultChord(binding, original);
    })
  );
}
