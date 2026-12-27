import {
  bindingsIn,
  bindingsOn,
  type Keymap,
  type KeyPress,
  pressMatchesBinding,
  SHORTCUTS,
  type ShortcutBinding,
  type ShortcutId,
} from "@repo/sdk/electron-bridge";

type ShortcutOnPlatform = { id: ShortcutId; platform: string };

const KEY_WORDS: Record<string, string> = {
  Enter: "Enter",
  Escape: "Esc",
  Tab: "Tab",
  Space: "Space",
  Backspace: "Backspace",
  Delete: "Delete",
  Home: "Home",
  End: "End",
  PageUp: "PgUp",
  PageDown: "PgDn",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  _: "-",
};

const KEY_NAMES: Record<string, string> = {
  ...KEY_WORDS,
  Enter: "↵",
  Backspace: "⌫",
  Delete: "⌦",
};

function bindingsOf({
  id,
  platform,
}: ShortcutOnPlatform): readonly ShortcutBinding[] {
  const shortcut = SHORTCUTS.find((candidate) => candidate.id === id);
  return shortcut === undefined ? [] : bindingsOn(shortcut, platform);
}

function keyName(binding: ShortcutBinding, platform: string): string {
  const names = platform === "darwin" ? KEY_NAMES : KEY_WORDS;
  return names[binding.key] ?? binding.key.toUpperCase();
}

function modifierKeys(binding: ShortcutBinding, platform: string): string[] {
  if (platform !== "darwin") {
    return [
      ...(binding.ctrl ? ["Ctrl"] : []),
      ...(binding.alt ? ["Alt"] : []),
      ...(binding.shift ? ["Shift"] : []),
      ...(binding.meta ? ["Super"] : []),
    ];
  }
  const keys: string[] = [];
  if (binding.ctrl) keys.push("⌃");
  if (binding.alt) keys.push("⌥");
  if (binding.shift) keys.push("⇧");
  if (binding.meta) keys.push("⌘");
  return keys;
}

export function commandKeyOn(platform: string | null): string {
  return platform === "darwin" ? "⌘" : "Ctrl";
}

export function actsWhereFocused(id: ShortcutId): boolean {
  return SHORTCUTS.find((candidate) => candidate.id === id)?.route === "local";
}

function digitRun(
  bindings: readonly ShortcutBinding[],
): [ShortcutBinding, ShortcutBinding] | null {
  const first = bindings.at(0);
  const last = bindings.at(-1);
  if (first === undefined || last === undefined || first === last) return null;
  return bindings.every(({ key }) => /^\d$/u.test(key)) ? [first, last] : null;
}

export function chordKeys(
  binding: ShortcutBinding,
  platform: string,
): string[] {
  return [...modifierKeys(binding, platform), keyName(binding, platform)];
}

export function chordsOf(
  bindings: readonly ShortcutBinding[],
  platform: string,
): string[][] {
  const run = digitRun(bindings);
  if (run !== null) {
    const [first, last] = run;
    const range = `${keyName(first, platform)}–${keyName(last, platform)}`;
    return [[...modifierKeys(first, platform), range]];
  }
  return bindings.map((binding) => chordKeys(binding, platform));
}

export function shortcutKeys(id: ShortcutId, keymap: Keymap): string[] {
  return chordsOf(bindingsIn(keymap, id), keymap.platform)[0] ?? [];
}

export function shortcutText(id: ShortcutId, keymap: Keymap): string {
  return shortcutKeys(id, keymap).join(keymap.platform === "darwin" ? "" : "+");
}

export function keyPressOf(event: KeyboardEvent): KeyPress {
  return {
    key: event.key,
    code: event.code,
    meta: event.metaKey,
    alt: event.altKey,
    shift: event.shiftKey,
    ctrl: event.ctrlKey,
  };
}

export function pressesShortcut(
  event: KeyboardEvent,
  shortcut: ShortcutOnPlatform,
): boolean {
  const press = keyPressOf(event);
  return bindingsOf(shortcut).some((binding) =>
    pressMatchesBinding(press, binding),
  );
}
