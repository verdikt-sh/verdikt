import {
  bindingsIn,
  type Keymap,
  type ListedShortcut,
} from "@repo/sdk/electron-bridge";

import { chordKeys } from "~/lib/shortcut-keys";

type ModifierWord = readonly [typed: string, shown: string];

const MACOS_WORDS: readonly ModifierWord[] = [
  ["cmd", "⌘"],
  ["ctrl", "⌃"],
  ["alt", "⌥"],
  ["shift", "⇧"],
  ["⌘", "⌘"],
  ["⌃", "⌃"],
  ["⌥", "⌥"],
  ["⇧", "⇧"],
];

const LINUX_WORDS: readonly ModifierWord[] = [
  ["ctrl", "Ctrl"],
  ["alt", "Alt"],
  ["shift", "Shift"],
  ["super", "Super"],
];

type TypedKeys = { modifiers: ReadonlySet<string>; key: string };

function typedKeys(query: string, platform: string): TypedKeys {
  const words = platform === "darwin" ? MACOS_WORDS : LINUX_WORDS;
  const modifiers = new Set<string>();
  let key = "";
  for (const token of query.split(/[\s+]+/u)) {
    let rest = token;
    let word = words.find(([typed]) => rest.startsWith(typed));
    while (word !== undefined) {
      const [typed, shown] = word;
      modifiers.add(shown);
      rest = rest.slice(typed.length);
      word = words.find(([next]) => rest.startsWith(next));
    }
    key += rest;
  }
  return {
    modifiers,
    key: platform === "darwin" && key === "enter" ? "↵" : key,
  };
}

export function shortcutMatches(
  { id, label }: Pick<ListedShortcut, "id" | "label">,
  { query, keymap }: { query: string; keymap: Keymap },
): boolean {
  const wanted = query.trim().toLowerCase();
  if (label.toLowerCase().includes(wanted)) {
    return true;
  }
  const { modifiers, key } = typedKeys(wanted, keymap.platform);
  if (modifiers.size === 0 && key === "") {
    return false;
  }
  return bindingsIn(keymap, id).some((binding) => {
    const shown = chordKeys(binding, keymap.platform);
    const held = new Set(shown.slice(0, -1));
    return (
      [...modifiers].every((modifier) => held.has(modifier)) &&
      (shown.at(-1) ?? "").toLowerCase().includes(key)
    );
  });
}
