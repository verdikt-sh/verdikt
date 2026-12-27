import { bindingsIn, keymapOf } from "@repo/sdk/electron-bridge";
import { expect, it } from "vitest";

import {
  actsWhereFocused,
  chordsOf,
  pressesShortcut,
  shortcutKeys,
  shortcutText,
} from "~/lib/shortcut-keys";

const MACOS = keymapOf("darwin", {});
const LINUX = keymapOf("linux", {});

it("spells the chord the user gave a shortcut, and nothing for one they cleared", () => {
  const chord = {
    key: "ArrowUp",
    code: "ArrowUp",
    match: "code",
    meta: true,
    alt: true,
    shift: false,
    ctrl: false,
  } as const;
  const keymap = keymapOf("darwin", {
    darwin: { "command-menu": [chord], find: [] },
  });

  expect(shortcutKeys("command-menu", keymap)).toEqual(["⌥", "⌘", "↑"]);
  expect(shortcutText("command-menu", keymap)).toBe("⌥⌘↑");
  expect(shortcutKeys("find", keymap)).toEqual([]);
  expect(shortcutText("find", keymap)).toBe("");
});

it("spells a chord's modifiers in the mockup's order, then its key", () => {
  expect(shortcutKeys("toggle-sidebar", MACOS)).toEqual(["⌘", "B"]);
  expect(shortcutKeys("toggle-right-panel", MACOS)).toEqual(["⌥", "⌘", "B"]);
  expect(shortcutKeys("open-in-finder", MACOS)).toEqual(["⇧", "⌘", "O"]);
});

it("names the keys that have no character", () => {
  expect(shortcutKeys("show-file-full-page", MACOS)).toEqual(["⇧", "⌘", "↵"]);
  expect(shortcutKeys("close", MACOS)).toEqual(["Esc"]);
});

it("spells a run of chords as the range from its first key to its last", () => {
  expect(shortcutKeys("go-to-task", MACOS)).toEqual(["⌘", "1–9"]);
  expect(shortcutKeys("settings", MACOS)).toEqual(["⌘", ","]);
});

it("spells each chord of a shortcut that has several, and the first as its hint", () => {
  expect(chordsOf(bindingsIn(MACOS, "open-file"), "darwin")).toEqual([
    ["⌘", "T"],
    ["⌘", "P"],
  ]);
  expect(shortcutKeys("open-file", MACOS)).toEqual(["⌘", "T"]);
  expect(chordsOf(bindingsIn(MACOS, "previous-tab"), "darwin")).toEqual([
    ["⌃", "⇧", "Tab"],
    ["⇧", "⌘", "["],
  ]);
  expect(chordsOf(bindingsIn(MACOS, "go-to-tab"), "darwin")).toEqual([
    ["⌃", "1–9"],
  ]);
  expect(chordsOf(bindingsIn(LINUX, "next-tab"), "linux")).toEqual([
    ["Ctrl", "Tab"],
  ]);
});

it("spells ⌃⇧- by its key, not by the character it types", () => {
  expect(chordsOf(bindingsIn(MACOS, "back"), "darwin")).toEqual([
    ["⌘", "["],
    ["⌃", "-"],
  ]);
  expect(chordsOf(bindingsIn(MACOS, "forward"), "darwin")).toEqual([
    ["⌘", "]"],
    ["⌃", "⇧", "-"],
  ]);
});

it("shows no key on a platform the registry declares no chord for", () => {
  expect(shortcutKeys("toggle-sidebar", keymapOf("win32", {}))).toEqual([]);
});

function keydown(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent("keydown", init);
}

it("recognises a press by the chord the registry declares", () => {
  const close = { id: "close", platform: "darwin" } as const;

  expect(
    pressesShortcut(keydown({ key: "Escape", code: "Escape" }), close),
  ).toBe(true);
  expect(
    pressesShortcut(
      keydown({ key: "Escape", code: "Escape", metaKey: true }),
      close,
    ),
  ).toBe(false);
  expect(pressesShortcut(keydown({ key: "Enter", code: "Enter" }), close)).toBe(
    false,
  );
});

it("reads a key by its character or by its place, as the registry says", () => {
  const settings = { id: "settings", platform: "darwin" } as const;
  const goToTask = { id: "go-to-task", platform: "darwin" } as const;

  expect(
    pressesShortcut(
      keydown({ key: ",", code: "KeyM", metaKey: true }),
      settings,
    ),
  ).toBe(true);
  expect(
    pressesShortcut(
      keydown({ key: "&", code: "Digit1", metaKey: true }),
      goToTask,
    ),
  ).toBe(true);
});

it("recognises no press on a platform the registry declares no chord for", () => {
  expect(
    pressesShortcut(keydown({ key: "Escape", code: "Escape" }), {
      id: "close",
      platform: "win32",
    }),
  ).toBe(false);
});

it("tells a key that acts only where the focus is from a chord the whole app answers", () => {
  expect(actsWhereFocused("mark-unread")).toBe(true);
  expect(actsWhereFocused("confirm")).toBe(true);
  expect(actsWhereFocused("open-in-editor")).toBe(false);
  expect(actsWhereFocused("command-menu")).toBe(false);
});

it("spells a chord in words on Linux, Ctrl before Alt before Shift", () => {
  expect(shortcutKeys("command-menu", LINUX)).toEqual(["Ctrl", "Shift", "K"]);
  expect(shortcutKeys("toggle-right-panel", LINUX)).toEqual([
    "Ctrl",
    "Alt",
    "B",
  ]);
  expect(shortcutKeys("show-file-full-page", LINUX)).toEqual([
    "Ctrl",
    "Shift",
    "Enter",
  ]);
  expect(shortcutKeys("go-to-task", LINUX)).toEqual(["Ctrl", "1–9"]);
});

it("joins a chord's keys with + on Linux and with nothing on macOS", () => {
  expect(shortcutText("open-in-finder", LINUX)).toBe("Ctrl+Alt+O");
  expect(shortcutText("open-in-finder", MACOS)).toBe("⇧⌘O");
});

it("recognises Ctrl+Shift+K as the command menu on Linux, and not Ctrl+K, which the terminal needs", () => {
  const menu = { id: "command-menu", platform: "linux" } as const;

  expect(
    pressesShortcut(
      keydown({ key: "K", code: "KeyK", ctrlKey: true, shiftKey: true }),
      menu,
    ),
  ).toBe(true);
  expect(
    pressesShortcut(keydown({ key: "k", code: "KeyK", ctrlKey: true }), menu),
  ).toBe(false);
});
