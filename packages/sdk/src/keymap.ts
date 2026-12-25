import type {
  ShortcutChord,
  ShortcutOverrides,
} from "./preference.contract.js";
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

type RegisteredShortcut = (typeof SHORTCUTS)[number];

type ChordKeys = Omit<ShortcutChord, "match">;

type Choice = {
  shortcut: RegisteredShortcut;
  platform: string;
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

const TYPED_ELSEWHERE: readonly string[] = [
  ...LETTERS,
  ...LETTERS.map((letter) => letter.toUpperCase()),
  "+",
  "-",
  "=",
];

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
        match: place === null && key !== "+" ? "code" : "key",
        meta: modifiers.includes("meta"),
        ctrl: modifiers.includes("ctrl"),
        alt: modifiers.includes("alt"),
        shift: modifiers.includes("shift"),
        yieldsTo: [],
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
  ...kept("terminal", ["ctrl", "shift"], ARROWS.join(" ")),
  ...kept("system", ["ctrl", "alt"], "KeyT KeyL Delete Backspace"),
  ...kept(
    "system",
    ["ctrl", "alt"],
    `${ARROWS.join(" ")} ${FUNCTION_KEYS.join(" ")}`,
  ),
  ...kept("system", ["ctrl", "alt", "shift"], ARROWS.join(" ")),
];

function hasItsModifier(press: KeyPress, platform: string): boolean {
  if (platform === "darwin") {
    return press.meta || (press.ctrl && press.code === "Tab" && !press.alt);
  }
  return press.ctrl;
}

function isKnownKey(code: string): boolean {
  return (
    /^(?:Key[A-Z]|Digit\d)$/u.test(code) ||
    Object.hasOwn(PUNCTUATION, code) ||
    NAMED_KEYS.has(code)
  );
}

export function chordRefusal(
  press: KeyPress,
  platform: string,
): ChordRefusal | null {
  if (!hasItsModifier(press, platform)) {
    return "modifier";
  }
  if (platform !== "darwin" && press.meta) {
    return "system";
  }
  if (!isKnownKey(press.code)) {
    return "key";
  }
  const keptChords = platform === "darwin" ? KEPT_ON_MACOS : KEPT_ON_LINUX;
  const keeper = keptChords.find(({ binding }) =>
    pressMatchesBinding(press, binding),
  );
  return keeper?.by ?? null;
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

function bindingFrom(chord: ShortcutChord): ShortcutBinding {
  const typesElsewhere =
    chord.match === "code" &&
    !chord.alt &&
    Object.hasOwn(PUNCTUATION, chord.code);
  if (!typesElsewhere) {
    return { ...chord, yieldsTo: [] };
  }
  const yieldsTo = chord.shift
    ? TYPED_ELSEWHERE
    : [...TYPED_ELSEWHERE, ...PLACE_OF.keys()];
  return { ...chord, yieldsTo };
}

export function shareChord(one: ChordKeys, other: ChordKeys): boolean {
  return (
    one.meta === other.meta &&
    one.ctrl === other.ctrl &&
    one.alt === other.alt &&
    one.shift === other.shift &&
    one.code === other.code
  );
}

export function overridesOn(
  platform: string,
  overrides: ShortcutOverrides,
): Readonly<Record<string, readonly ShortcutChord[]>> {
  return platform === "darwin" || platform === "linux"
    ? (overrides[platform] ?? {})
    : {};
}

function usableIn(
  { shortcut, platform, chords }: Choice,
  taken: readonly ShortcutBinding[],
): readonly ShortcutBinding[] | null {
  const defaults = bindingsOn(shortcut, platform);
  const usable = chords.flatMap((chord) => {
    const original =
      defaults.find((binding) => shareChord(binding, chord)) ?? null;
    const isUsable =
      !taken.some((binding) => shareChord(binding, chord)) &&
      (original !== null || chordRefusal(chord, platform) === null);
    return isUsable ? [original ?? bindingFrom(chord)] : [];
  });
  return chords.length > 0 && usable.length === 0 ? null : usable;
}

export function keymapOf(
  platform: string,
  overrides: ShortcutOverrides,
): Keymap {
  const own = overridesOn(platform, overrides);
  const taken: ShortcutBinding[] = SHORTCUTS.filter(
    (shortcut) => !shortcut.editable,
  ).flatMap((shortcut) => bindingsOn(shortcut, platform));
  const chosen = new Map<ShortcutId, readonly ShortcutBinding[]>();
  for (const shortcut of SHORTCUTS) {
    const chords = Object.hasOwn(own, shortcut.id)
      ? (own[shortcut.id] ?? null)
      : null;
    const usable =
      shortcut.editable && chords !== null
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
): { shortcut: Shortcut & { id: ShortcutId }; index: number } | null {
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
