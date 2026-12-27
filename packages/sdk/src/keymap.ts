import type { ShortcutChord, ShortcutChanges } from "./preference.contract.js";
import {
  bindingsOn,
  type KeyPress,
  pressMatchesBinding,
  type Shortcut,
  type ShortcutBinding,
  type ShortcutId,
  SHORTCUTS,
} from "./shortcuts.js";

export type Keymap = {
  platform: string;
  bindings: ReadonlyMap<ShortcutId, readonly ShortcutBinding[]>;
};

export type ChordRefusal = "modifier" | "key" | "system" | "menu" | "terminal";

type Modifier = "meta" | "ctrl" | "alt" | "shift";

type Keeper = Extract<ChordRefusal, "system" | "menu" | "terminal">;

type KeptChord = { by: Keeper; binding: ShortcutBinding };

export type KeymapPlatform = keyof ShortcutChanges;

type PlatformRules = {
  hasItsModifier: (press: KeyPress) => boolean;
  leavesToTerminal: (chord: ChordKeys) => boolean;
  keepsMeta: boolean;
  kept: readonly KeptChord[];
};

type KeptCheck = {
  platform: string;
  isKept: (binding: ShortcutBinding) => boolean;
};

type RegisteredShortcut = (typeof SHORTCUTS)[number];

export type PressedShortcut = {
  shortcut: Shortcut & { id: ShortcutId };
  index: number;
};

type ChordKeys = Omit<ShortcutChord, "match">;

type Choice = {
  shortcut: RegisteredShortcut;
  platform: KeymapPlatform;
  chords: readonly ShortcutChord[];
};

const LETTERS = "a b c d e f g h i j k l m n o p q r s t u v w x y z".split(
  " ",
);

const PUNCTUATION: Readonly<Record<string, string>> = {
  BracketLeft: "[",
  BracketRight: "]",
  Slash: "/",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  Period: ".",
  Comma: ",",
  IntlBackslash: "<",
};

const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

const FUNCTION_KEYS = Array.from(
  { length: 12 },
  (_, index) => `F${String(index + 1)}`,
);

const NAMED_KEYS: ReadonlySet<string> = new Set([
  ...ARROWS,
  ...FUNCTION_KEYS,
  "Enter",
  "Tab",
  "Space",
  "Backspace",
  "Delete",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

const MATCHED_BY_PLACE: ReadonlySet<string> = new Set([
  "IntlBackslash",
  "Quote",
]);

const PLACE_OF: ReadonlyMap<string, string> = new Map([
  ...LETTERS.map((letter) => [letter, `Key${letter.toUpperCase()}`] as const),
  ...Object.entries(PUNCTUATION)
    .filter(([code]) => !MATCHED_BY_PLACE.has(code))
    .map(([code, key]) => [key, code] as const),
]);

const TYPED_LETTERS: readonly string[] = [
  ...LETTERS,
  ...LETTERS.map((letter) => letter.toUpperCase()),
];

const KEPT_CHARACTERS: ReadonlySet<string> = new Set(["+", "_", "@"]);

const DASHES: ReadonlySet<string> = new Set(["-", "_"]);

const FOREIGN_CHARACTER = /^[^ -~]$/u;
const LATIN_CHARACTER = /^\p{Script=Latin}$/u;

function kept(
  by: Keeper,
  modifiers: readonly Modifier[],
  keys: string,
): KeptChord[] {
  return keys.split(" ").map((key) => {
    const place = PLACE_OF.get(key) ?? null;
    return {
      by,
      binding: {
        key,
        code: place ?? key,
        match: place === null && !KEPT_CHARACTERS.has(key) ? "code" : "key",
        meta: modifiers.includes("meta"),
        ctrl: modifiers.includes("ctrl"),
        alt: modifiers.includes("alt"),
        shift: modifiers.includes("shift"),
        yieldsTo: [],
        yieldsToTerminal: false,
      },
    };
  });
}

const KEPT_ON_MACOS: readonly KeptChord[] = [
  ...kept("menu", ["meta"], "z x c v a r Digit0 = + -"),
  ...kept("menu", ["meta", "shift"], "z r w Equal +"),
  ...kept("menu", ["meta", "alt"], "KeyI"),
  ...kept("menu", ["meta", "alt", "shift"], "KeyV"),
  ...kept("menu", ["meta", "ctrl"], "f"),
  ...kept("system", ["meta"], "h m q ` Tab Space"),
  ...kept("system", ["meta"], `${ARROWS.join(" ")} Backspace Delete`),
  ...kept("system", ["meta", "shift"], `q Tab Backquote ${ARROWS.join(" ")}`),
  ...kept("system", ["meta", "shift"], "Digit3 Digit4 Digit5"),
  ...kept("system", ["meta", "alt"], "KeyH KeyD Space"),
  ...kept("system", ["meta", "ctrl"], "q Space"),
  ...kept("system", ["meta", "ctrl", "shift"], "Digit3 Digit4"),
];

const KEPT_ON_LINUX: readonly KeptChord[] = [
  ...kept("menu", ["ctrl"], "Digit0 = + -"),
  ...kept("menu", ["ctrl", "shift"], "z r i q Equal +"),
  ...kept("terminal", ["ctrl"], `${LETTERS.join(" ")} [ ] \\ / Space`),
  ...kept("terminal", ["ctrl"], `${ARROWS.join(" ")} Backspace Delete`),
  ...kept("terminal", ["ctrl"], "Home End"),
  ...kept("terminal", ["ctrl", "shift"], `${ARROWS.join(" ")} _ @`),
  ...kept("system", ["ctrl", "alt"], "KeyT KeyL Delete Backspace"),
  ...kept(
    "system",
    ["ctrl", "alt"],
    `${ARROWS.join(" ")} ${FUNCTION_KEYS.join(" ")}`,
  ),
  ...kept("system", ["ctrl", "alt", "shift"], ARROWS.join(" ")),
];

const RULES: Readonly<Record<KeymapPlatform, PlatformRules>> = {
  darwin: {
    hasItsModifier: ({ meta, ctrl, alt, code, key }) =>
      meta || (ctrl && !alt && (code === "Tab" || DASHES.has(key))),
    leavesToTerminal: ({ meta, code }) => !meta && code !== "Tab",
    keepsMeta: false,
    kept: KEPT_ON_MACOS,
  },
  linux: {
    hasItsModifier: ({ ctrl }) => ctrl,
    leavesToTerminal: () => false,
    keepsMeta: true,
    kept: KEPT_ON_LINUX,
  },
};

export function isKeymapPlatform(platform: string): platform is KeymapPlatform {
  return Object.hasOwn(RULES, platform);
}

function isKnownKey(code: string): boolean {
  return (
    /^(?:Key[A-Z]|Digit\d)$/u.test(code) ||
    Object.hasOwn(PUNCTUATION, code) ||
    NAMED_KEYS.has(code)
  );
}

function chordKeeper(
  press: KeyPress,
  { platform, isKept }: KeptCheck,
): ChordRefusal | null {
  if (!isKeymapPlatform(platform)) {
    return "key";
  }
  const { hasItsModifier, keepsMeta, kept: keptChords } = RULES[platform];
  if (!hasItsModifier(press)) {
    return "modifier";
  }
  if (keepsMeta && press.meta) {
    return "system";
  }
  if (!isKnownKey(press.code)) {
    return "key";
  }
  return keptChords.find(({ binding }) => isKept(binding))?.by ?? null;
}

export function chordRefusal(
  press: KeyPress,
  platform: string,
): ChordRefusal | null {
  return chordKeeper(press, {
    platform,
    isKept: (binding) => pressMatchesBinding(press, binding),
  });
}

function usKeyAt(code: string): string | null {
  const plain = /^(?:Key|Digit)(.)$/u.exec(code)?.[1] ?? null;
  return plain?.toLowerCase() ?? PUNCTUATION[code] ?? null;
}

function characterOf(press: KeyPress): string | null {
  if (press.alt) {
    return null;
  }
  const isForeign =
    FOREIGN_CHARACTER.test(press.key) && !LATIN_CHARACTER.test(press.key);
  const typed = isForeign ? usKeyAt(press.code) : press.key.toLowerCase();
  if (typed === null) {
    return null;
  }
  const isLetter = /^[a-z]$/u.test(typed);
  return isLetter || (!press.shift && PLACE_OF.has(typed)) ? typed : null;
}

function plainKeyOf(press: KeyPress): string | null {
  const isPlain = !press.shift && !press.alt && press.key.length === 1;
  return isPlain ? press.key : null;
}

export function chordOf(
  press: KeyPress,
  keyLabel: string | null,
): ShortcutChord {
  const { code, meta, alt, shift, ctrl } = press;
  const modifiers = { meta, alt, shift, ctrl };
  const typed = characterOf(press);
  const place = typed === null ? null : (PLACE_OF.get(typed) ?? null);
  if (typed !== null && place !== null) {
    return { key: typed, code: place, match: "key", ...modifiers };
  }
  const keepsItsName = code.startsWith("Digit") || NAMED_KEYS.has(code);
  const label = keepsItsName ? null : (keyLabel ?? plainKeyOf(press));
  return {
    key: label ?? usKeyAt(code) ?? code,
    code,
    match: "code",
    ...modifiers,
  };
}

function sameModifiers(one: ChordKeys, other: ChordKeys): boolean {
  return (
    one.meta === other.meta &&
    one.ctrl === other.ctrl &&
    one.alt === other.alt &&
    one.shift === other.shift
  );
}

function charactersKeptWith(
  chord: ShortcutChord,
  platform: KeymapPlatform,
): string[] {
  return RULES[platform].kept
    .filter(
      ({ binding }) => binding.match === "key" && sameModifiers(binding, chord),
    )
    .flatMap(({ binding: { key } }) => [key, key.toUpperCase()]);
}

function bindingFrom(
  chord: ShortcutChord,
  platform: KeymapPlatform,
): ShortcutBinding {
  const own = {
    ...chord,
    yieldsToTerminal: RULES[platform].leavesToTerminal(chord),
  };
  if (chord.match === "key" || chord.alt) {
    return { ...own, yieldsTo: [] };
  }
  const keptHere = charactersKeptWith(chord, platform);
  const typesText =
    chord.code.startsWith("Key") || Object.hasOwn(PUNCTUATION, chord.code);
  if (!typesText) {
    return { ...own, yieldsTo: keptHere };
  }
  const plain = chord.shift ? [] : PLACE_OF.keys();
  return { ...own, yieldsTo: [...TYPED_LETTERS, ...plain, ...keptHere] };
}

function isKeptFrom(binding: ShortcutBinding, platform: string): boolean {
  const refusal = chordKeeper(binding, {
    platform,
    isKept: (keptBinding) => pressMatchesBinding(keptBinding, binding),
  });
  return refusal !== null;
}

export function shareChord(one: ChordKeys, other: ChordKeys): boolean {
  return sameModifiers(one, other) && one.code === other.code;
}

export function isDefaultChord(
  chord: ShortcutChord,
  original: ShortcutBinding,
): boolean {
  return (
    shareChord(chord, original) &&
    chord.match === original.match &&
    (original.match === "code" ||
      chord.key.toLowerCase() === original.key.toLowerCase())
  );
}

export function changesOn(
  platform: string,
  changes: ShortcutChanges,
): Readonly<Record<string, readonly ShortcutChord[]>> {
  return isKeymapPlatform(platform) ? (changes[platform] ?? {}) : {};
}

function usableIn(
  { shortcut, platform, chords }: Choice,
  taken: readonly ShortcutBinding[],
): readonly ShortcutBinding[] | null {
  const defaults = bindingsOn(shortcut, platform);
  const usable = chords.flatMap((chord) => {
    if (taken.some((binding) => shareChord(binding, chord))) {
      return [];
    }
    const original = defaults.find((one) => isDefaultChord(chord, one)) ?? null;
    if (original !== null) {
      return [original];
    }
    const binding = bindingFrom(chord, platform);
    return isKeptFrom(binding, platform) ? [] : [binding];
  });
  return chords.length > 0 && usable.length === 0 ? null : usable;
}

export function keymapOf(platform: string, changes: ShortcutChanges): Keymap {
  const own = changesOn(platform, changes);
  const taken: ShortcutBinding[] = SHORTCUTS.filter(
    (shortcut) => !shortcut.editable,
  ).flatMap((shortcut) => bindingsOn(shortcut, platform));
  const chosen = new Map<ShortcutId, readonly ShortcutBinding[]>();
  for (const shortcut of SHORTCUTS) {
    const chords = Object.hasOwn(own, shortcut.id)
      ? (own[shortcut.id] ?? null)
      : null;
    const usable =
      shortcut.editable && chords !== null && isKeymapPlatform(platform)
        ? usableIn({ shortcut, platform, chords }, taken)
        : null;
    if (usable !== null) {
      taken.push(...usable);
      chosen.set(shortcut.id, usable);
    }
  }
  const bindings = new Map<ShortcutId, readonly ShortcutBinding[]>();
  for (const shortcut of SHORTCUTS) {
    const defaults = bindingsOn(shortcut, platform);
    const free = shortcut.editable
      ? defaults.filter((one) => !taken.some((other) => shareChord(one, other)))
      : defaults;
    bindings.set(shortcut.id, chosen.get(shortcut.id) ?? free);
  }
  return { platform, bindings };
}

export function bindingsIn(
  keymap: Keymap,
  id: ShortcutId,
): readonly ShortcutBinding[] {
  return keymap.bindings.get(id) ?? [];
}

export function shortcutPressed(
  press: KeyPress,
  keymap: Keymap,
): PressedShortcut | null {
  for (const shortcut of SHORTCUTS) {
    const index = bindingsIn(keymap, shortcut.id).findIndex((binding) =>
      pressMatchesBinding(press, binding),
    );
    if (index !== -1) {
      return { shortcut, index };
    }
  }
  return null;
}

export function yieldsToTerminal(
  { shortcut, index }: PressedShortcut,
  keymap: Keymap,
): boolean {
  return bindingsIn(keymap, shortcut.id)[index]?.yieldsToTerminal === true;
}

export function decidedInMain(
  pressed: PressedShortcut,
  keymap: Keymap,
): boolean {
  const { route, acts } = pressed.shortcut;
  return route === "main" && acts && !yieldsToTerminal(pressed, keymap);
}

export function isKeyPress(value: unknown): value is KeyPress {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (
    ["key", "code"].every(
      (name) => typeof Reflect.get(value, name) === "string",
    ) &&
    ["meta", "alt", "shift", "ctrl"].every(
      (name) => typeof Reflect.get(value, name) === "boolean",
    )
  );
}
