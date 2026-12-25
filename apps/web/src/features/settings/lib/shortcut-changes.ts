import {
  bindingsIn,
  bindingsOn,
  type ChordRefusal,
  type Keymap,
  type KeyPress,
  overridesOn,
  pressMatchesBinding,
  shareChord,
  type ShortcutBinding,
  type ShortcutChord,
  type ShortcutId,
  type ShortcutOverrides,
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

const TYPED_MODIFIERS: Readonly<Record<string, string>> = {
  cmd: "⌘",
  ctrl: "⌃",
  alt: "⌥",
  shift: "⇧",
  enter: "↵",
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

function sameChords(
  chords: readonly ShortcutChord[],
  others: readonly ShortcutChord[],
): boolean {
  return (
    chords.length === others.length &&
    chords.every((chord, index) => {
      const other = others[index];
      return other !== undefined && shareChord(chord, other);
    })
  );
}

function onPlatform(
  overrides: ShortcutOverrides,
  own: { platform: string; chords: ReadonlyMap<string, ShortcutChord[]> },
): ShortcutOverrides {
  const others = Object.fromEntries(
    Object.entries(overrides).filter(([name]) => name !== own.platform),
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

export function ownerOf({ keymap, wanted }: Change): ListedShortcut | null {
  return (
    SHORTCUTS.find(
      ({ id }) =>
        id !== wanted.id &&
        bindingsIn(keymap, id).some((binding) => collides(binding, wanted)),
    ) ?? null
  );
}

export function withChords(
  overrides: ShortcutOverrides,
  { keymap, wanted }: Change,
): ShortcutOverrides {
  const { platform } = keymap;
  const chords = new Map<string, ShortcutChord[]>(
    Object.entries(overridesOn(platform, overrides)).map(([id, kept]) => [
      id,
      [...kept],
    ]),
  );
  for (const shortcut of SHORTCUTS) {
    const bindings = bindingsIn(keymap, shortcut.id);
    const left =
      shortcut.id === wanted.id
        ? wanted.chords
        : bindings.filter((binding) => !collides(binding, wanted));
    if (shortcut.id !== wanted.id && left.length === bindings.length) {
      continue;
    }
    if (sameChords(left, bindingsOn(shortcut, platform))) {
      chords.delete(shortcut.id);
    } else {
      chords.set(shortcut.id, left.map(chordFrom));
    }
  }
  return onPlatform(overrides, { platform, chords });
}

export function withDefaults(
  overrides: ShortcutOverrides,
  platform: string,
): ShortcutOverrides {
  return onPlatform(overrides, { platform, chords: new Map() });
}

export function isChanged(
  id: ShortcutId,
  { platform, overrides }: { platform: string; overrides: ShortcutOverrides },
): boolean {
  return Object.hasOwn(overridesOn(platform, overrides), id);
}

export function refusalWords(
  refusal: ChordRefusal,
  { platform, press }: { platform: string; press: KeyPress },
): string {
  const onMac = platform === "darwin";
  switch (refusal) {
    case "modifier":
      return onMac ? "Add ⌘" : "Add Ctrl";
    case "key":
      return "This key cannot be used";
    case "system":
      return onMac ? "macOS keeps this one" : "The desktop keeps this one";
    case "menu":
      return "Verdikt’s menu keeps this one";
    case "terminal":
      return press.shift
        ? "The terminal keeps this one"
        : "The terminal keeps this one, add Shift";
  }
}

function typedKeys(query: string, platform: string): string {
  const typed = query.replaceAll(/[\s+]/gu, "");
  if (platform !== "darwin") {
    return typed;
  }
  return Object.entries(TYPED_MODIFIERS).reduce(
    (text, [word, symbol]) => text.replaceAll(word, symbol),
    typed,
  );
}

export function shortcutMatches(
  { id, label }: Pick<ListedShortcut, "id" | "label">,
  { query, keymap }: { query: string; keymap: Keymap },
): boolean {
  const wanted = query.trim().toLowerCase();
  if (label.toLowerCase().includes(wanted)) {
    return true;
  }
  const keys = typedKeys(wanted, keymap.platform);
  return bindingsIn(keymap, id).some((binding) =>
    chordKeys(binding, keymap.platform).join("").toLowerCase().includes(keys),
  );
}
