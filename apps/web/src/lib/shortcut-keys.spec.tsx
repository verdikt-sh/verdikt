import { expect, it } from "vitest";

import {
  actsWhereFocused,
  pressesShortcut,
  shortcutChords,
  shortcutKeys,
  shortcutText,
} from "~/lib/shortcut-keys";

it("spells a chord's modifiers in the mockup's order, then its key", () => {
  expect(shortcutKeys("toggle-sidebar", "darwin")).toEqual(["⌘", "B"]);
  expect(shortcutKeys("toggle-right-panel", "darwin")).toEqual(["⌥", "⌘", "B"]);
  expect(shortcutKeys("open-in-finder", "darwin")).toEqual(["⇧", "⌘", "O"]);
});

it("names the keys that have no character", () => {
  expect(shortcutKeys("show-file-full-page", "darwin")).toEqual([
    "⇧",
    "⌘",
    "↵",
  ]);
  expect(shortcutKeys("close", "darwin")).toEqual(["Esc"]);
});

it("spells a run of chords as the range from its first key to its last", () => {
  expect(shortcutKeys("go-to-task", "darwin")).toEqual(["⌘", "1–9"]);
  expect(shortcutKeys("settings", "darwin")).toEqual(["⌘", ","]);
});

it("spells each chord of a shortcut that has several, and the first as its hint", () => {
  expect(shortcutChords("open-file", "darwin")).toEqual([
    ["⌘", "T"],
    ["⌘", "P"],
  ]);
  expect(shortcutKeys("open-file", "darwin")).toEqual(["⌘", "T"]);
  expect(shortcutChords("previous-tab", "darwin")).toEqual([
    ["⌃", "⇧", "Tab"],
    ["⇧", "⌘", "["],
  ]);
  expect(shortcutChords("go-to-tab", "darwin")).toEqual([["⌃", "1–9"]]);
  expect(shortcutChords("next-tab", "linux")).toEqual([["Ctrl", "Tab"]]);
});

it("shows no key on a platform the registry declares no chord for", () => {
  expect(shortcutKeys("toggle-sidebar", "win32")).toEqual([]);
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
  expect(shortcutKeys("command-menu", "linux")).toEqual(["Ctrl", "Shift", "K"]);
  expect(shortcutKeys("toggle-right-panel", "linux")).toEqual([
    "Ctrl",
    "Alt",
    "B",
  ]);
  expect(shortcutKeys("show-file-full-page", "linux")).toEqual([
    "Ctrl",
    "Shift",
    "Enter",
  ]);
  expect(shortcutKeys("go-to-task", "linux")).toEqual(["Ctrl", "1–9"]);
});

it("joins a chord's keys with + on Linux and with nothing on macOS", () => {
  expect(shortcutText("open-in-finder", "linux")).toBe("Ctrl+Alt+O");
  expect(shortcutText("open-in-finder", "darwin")).toBe("⇧⌘O");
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
