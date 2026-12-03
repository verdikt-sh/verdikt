import {
  bindingsOn,
  pressMatchesBinding,
  SHORTCUTS,
  type ShortcutBinding,
  type ShortcutId,
} from "@repo/sdk/electron-bridge";

type ShortcutOnPlatform = { id: ShortcutId; platform: string };

const KEY_NAMES: Record<string, string> = {
  Enter: "↵",
  Escape: "Esc",
};

const KEY_WORDS: Record<string, string> = {
  Enter: "Enter",
  Escape: "Esc",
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

export function actsWhereFocused(id: ShortcutId): boolean {
  return SHORTCUTS.find((candidate) => candidate.id === id)?.route === "local";
}

export function shortcutKeys(id: ShortcutId, platform: string): string[] {
  const bindings = bindingsOf({ id, platform });
  const first = bindings.at(0);
  const last = bindings.at(-1);
  if (first === undefined || last === undefined) {
    return [];
  }
  const key =
    first === last
      ? keyName(first, platform)
      : `${keyName(first, platform)}–${keyName(last, platform)}`;
  return [...modifierKeys(first, platform), key];
}

export function shortcutText(id: ShortcutId, platform: string): string {
  return shortcutKeys(id, platform).join(platform === "darwin" ? "" : "+");
}

export function pressesShortcut(
  event: KeyboardEvent,
  shortcut: ShortcutOnPlatform,
): boolean {
  const press = {
    key: event.key,
    code: event.code,
    meta: event.metaKey,
    alt: event.altKey,
    shift: event.shiftKey,
    ctrl: event.ctrlKey,
  };
  return bindingsOf(shortcut).some((binding) =>
    pressMatchesBinding(press, binding),
  );
}
