import { expect, it } from "vitest";

import {
  actsWhereFocused,
  pressesShortcut,
  shortcutKeys,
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

it("shows no key on a platform the registry declares no chord for", () => {
  expect(shortcutKeys("toggle-sidebar", "linux")).toEqual([]);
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
      platform: "linux",
    }),
  ).toBe(false);
});

it("tells a key that acts only where the focus is from a chord the whole app answers", () => {
  expect(actsWhereFocused("mark-unread")).toBe(true);
  expect(actsWhereFocused("confirm")).toBe(true);
  expect(actsWhereFocused("open-in-editor")).toBe(false);
  expect(actsWhereFocused("command-menu")).toBe(false);
});
