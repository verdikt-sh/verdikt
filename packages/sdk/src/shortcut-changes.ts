import {
  changesOn,
  type ChordRefusal,
  isDefaultChord,
  isKeymapPlatform,
  bindingsIn,
  type Keymap,
  type KeymapPlatform,
  shareChord,
} from "./keymap.js";
import type { ShortcutChanges, ShortcutChord } from "./preference.contract.js";
import {
  bindingsOn,
  type KeyPress,
  pressMatchesBinding,
  type ShortcutBinding,
  type ShortcutId,
  SHORTCUTS,
} from "./shortcuts.js";

export type ListedShortcut = (typeof SHORTCUTS)[number];

export type WantedChords = {
  id: ShortcutId;
  chords: readonly ShortcutChord[];
  press: KeyPress | null;
};

type Change = { keymap: Keymap; wanted: WantedChords };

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
