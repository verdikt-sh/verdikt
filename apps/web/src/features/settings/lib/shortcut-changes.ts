import {
  bindingsIn,
  bindingsOn,
  changesOn,
  type ChordRefusal,
  isDefaultChord,
  isKeymapPlatform,
  type Keymap,
  type KeymapPlatform,
  type KeyPress,
  pressMatchesBinding,
  shareChord,
  type ShortcutBinding,
  type ShortcutChord,
  type ShortcutId,
  type ShortcutChanges,
  SHORTCUTS,
} from "@repo/sdk/electron-bridge";

import { chordKeys } from "~/lib/shortcut-keys";

export type ListedShortcut = (typeof SHORTCUTS)[number];

export type WantedChords = {
  id: ShortcutId;
  chords: readonly ShortcutChord[];
  press: KeyPress | null;
};

type Change = { keymap: Keymap; wanted: WantedChords };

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

const REFUSAL_WORDS: Readonly<
  Record<KeymapPlatform, Readonly<Record<ChordRefusal, string>>>
> = {
  darwin: {
    modifier: "Add ⌘ or ⌃",
    key: "This key cannot be used",
    system: "macOS keeps this one",
    menu: "Verdikt’s menu keeps this one",
    terminal: "The terminal keeps this one",
  },
  linux: {
    modifier: "Add Ctrl",
    key: "This key cannot be used",
    system: "The desktop keeps this one",
    menu: "Verdikt’s menu keeps this one",
    terminal: "The terminal keeps this one",
  },
};

function chordFrom(binding: ShortcutChord): ShortcutChord {
  const { key, code, match, meta, alt, shift, ctrl } = binding;
  return { key, code, match, meta, alt, shift, ctrl };
}

function collides(binding: ShortcutBinding, wanted: WantedChords): boolean {
  return (
    wanted.chords.some((chord) => shareChord(binding, chord)) ||
    (wanted.press !== null && pressMatchesBinding(wanted.press, binding))
  );
}

function areDefaults(
  { chords, press }: Omit<WantedChords, "id">,
  defaults: readonly ShortcutBinding[],
): boolean {
  return (
    chords.length === defaults.length &&
    chords.every((chord, index) => {
      const original = defaults[index];
      return (
        original !== undefined &&
        (isDefaultChord(chord, original) ||
          (press !== null &&
            shareChord(chord, original) &&
            pressMatchesBinding(press, original)))
      );
    })
  );
}

function onPlatform(
  changes: ShortcutChanges,
  own: { platform: string; chords: ReadonlyMap<string, ShortcutChord[]> },
): ShortcutChanges {
  const others = Object.fromEntries(
    Object.entries(changes).filter(([name]) => name !== own.platform),
  );
  return own.chords.size === 0
    ? others
    : { ...others, [own.platform]: Object.fromEntries(own.chords) };
}

export function listedOn(platform: string): readonly ListedShortcut[] {
  return SHORTCUTS.filter(
    (shortcut) => bindingsOn(shortcut, platform).length > 0,
  );
}

export function defaultsOf(id: ShortcutId, platform: string): WantedChords {
  const shortcut = SHORTCUTS.find((candidate) => candidate.id === id);
  const chords = shortcut === undefined ? [] : bindingsOn(shortcut, platform);
  return { id, chords: chords.map(chordFrom), press: null };
}

export function ownersOf({
  keymap,
  wanted,
}: Change): readonly ListedShortcut[] {
  return SHORTCUTS.filter(
    ({ id }) =>
      id !== wanted.id &&
      bindingsIn(keymap, id).some((binding) => collides(binding, wanted)),
  );
}

export function namesOf(shortcuts: readonly ListedShortcut[]): string {
  return new Intl.ListFormat("en").format(
    shortcuts.map(({ label }) => `“${label}”`),
  );
}

export function withChords(
  changes: ShortcutChanges,
  { keymap, wanted }: Change,
): ShortcutChanges {
  const { platform } = keymap;
  const chords = new Map<string, ShortcutChord[]>(
    Object.entries(changesOn(platform, changes)).map(([id, kept]) => [
      id,
      [...kept],
    ]),
  );
  for (const shortcut of SHORTCUTS) {
    const bindings = bindingsIn(keymap, shortcut.id);
    const isWanted = shortcut.id === wanted.id;
    const left = bindings.filter((binding) => !collides(binding, wanted));
    if (!isWanted && left.length === bindings.length) {
      continue;
    }
    const kept = isWanted ? wanted : { chords: left, press: null };
    if (areDefaults(kept, bindingsOn(shortcut, platform))) {
      chords.delete(shortcut.id);
    } else {
      chords.set(shortcut.id, kept.chords.map(chordFrom));
    }
  }
  return onPlatform(changes, { platform, chords });
}

export function withDefaults(
  changes: ShortcutChanges,
  platform: string,
): ShortcutChanges {
  return onPlatform(changes, { platform, chords: new Map() });
}

export function isChanged(
  id: ShortcutId,
  { platform, changes }: { platform: string; changes: ShortcutChanges },
): boolean {
  return Object.hasOwn(changesOn(platform, changes), id);
}

export function refusalWords(
  refusal: ChordRefusal,
  { platform, press }: { platform: string; press: KeyPress },
): string {
  const words = isKeymapPlatform(platform)
    ? REFUSAL_WORDS[platform][refusal]
    : "This key cannot be used";
  return refusal === "terminal" && !press.shift ? `${words}, add Shift` : words;
}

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
