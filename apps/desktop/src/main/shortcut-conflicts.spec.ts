import {
  bindingsOn,
  SHORTCUTS,
  type ShortcutId,
} from "@repo/sdk/electron-bridge";
import { describe, expect, it } from "vitest";

import {
  type KeyInput,
  matchesBinding,
  matchShortcut,
} from "./shortcut-matcher.js";

type Modifier = "meta" | "alt" | "shift" | "control";

type Press = { key: string; code: string; with: readonly Modifier[] };

type Layout = {
  name: string;
  presses: Record<ShortcutId, readonly Press[]>;
  yields: Partial<Record<ShortcutId, readonly Press[]>>;
};

const PLATFORMS: readonly NodeJS.Platform[] = ["darwin"];

const DIGIT_CODES = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => `Digit${digit}`);

function command(key: string, code: string): Press {
  return { key, code, with: ["meta"] };
}

function digits(keys: readonly string[]): Press[] {
  return DIGIT_CODES.map((code, index) => command(keys[index] ?? "", code));
}

const US: Layout = {
  name: "US",
  yields: {},
  presses: {
    "command-menu": [command("k", "KeyK")],
    "new-task": [command("n", "KeyN")],
    "toggle-sidebar": [command("b", "KeyB")],
    "toggle-right-panel": [{ key: "∫", code: "KeyB", with: ["meta", "alt"] }],
    "open-in-editor": [command("o", "KeyO")],
    "open-in-finder": [{ key: "O", code: "KeyO", with: ["meta", "shift"] }],
    "show-file-full-page": [
      { key: "Enter", code: "Enter", with: ["meta", "shift"] },
    ],
    settings: [command(",", "Comma")],
    "go-to-task": digits(["1", "2", "3", "4", "5", "6", "7", "8", "9"]),
    back: [command("[", "BracketLeft")],
    forward: [command("]", "BracketRight")],
    find: [command("f", "KeyF")],
    "copy-contents": [{ key: "C", code: "KeyC", with: ["meta", "shift"] }],
    "copy-path": [{ key: "ç", code: "KeyC", with: ["meta", "alt"] }],
    "close-tab": [command("w", "KeyW")],
    close: [{ key: "Escape", code: "Escape", with: [] }],
    confirm: [command("Enter", "Enter")],
    "mark-unread": [{ key: "u", code: "KeyU", with: [] }],
  },
};

const AZERTY: Layout = {
  name: "French AZERTY",
  yields: {},
  presses: {
    ...US.presses,
    "toggle-right-panel": [{ key: "ß", code: "KeyB", with: ["meta", "alt"] }],
    settings: [command(",", "KeyM")],
    "go-to-task": digits(["&", "é", '"', "'", "(", "§", "è", "!", "ç"]),
    back: [command("^", "BracketLeft")],
    forward: [command("$", "BracketRight")],
    "close-tab": [command("w", "KeyZ")],
  },
};

const RUSSIAN_LATIN_UNDER_COMMAND: Layout = {
  name: "Russian, Latin under ⌘",
  presses: US.presses,
  yields: {},
};

const RUSSIAN: Layout = {
  name: "Russian, Cyrillic under ⌘",
  yields: {},
  presses: {
    "command-menu": [command("л", "KeyK")],
    "new-task": [command("т", "KeyN")],
    "toggle-sidebar": [command("и", "KeyB")],
    "toggle-right-panel": [{ key: "≠", code: "KeyB", with: ["meta", "alt"] }],
    "open-in-editor": [command("щ", "KeyO")],
    "open-in-finder": [{ key: "Щ", code: "KeyO", with: ["meta", "shift"] }],
    "show-file-full-page": US.presses["show-file-full-page"],
    settings: [command("б", "Comma")],
    "go-to-task": US.presses["go-to-task"],
    back: [command("х", "BracketLeft")],
    forward: [command("ъ", "BracketRight")],
    find: [command("а", "KeyF")],
    "copy-contents": [{ key: "С", code: "KeyC", with: ["meta", "shift"] }],
    "copy-path": [{ key: "≈", code: "KeyC", with: ["meta", "alt"] }],
    "close-tab": [command("ц", "KeyW")],
    close: US.presses.close,
    confirm: US.presses.confirm,
    "mark-unread": [{ key: "г", code: "KeyU", with: [] }],
  },
};

const CLOSE_WINDOW: readonly Press[] = [
  { key: "W", code: "KeyW", with: ["meta", "shift"] },
  { key: "W", code: "KeyZ", with: ["meta", "shift"] },
  { key: "Ц", code: "KeyW", with: ["meta", "shift"] },
];
const GERMAN_PLUS = command("+", "BracketRight");

const GERMAN: Layout = {
  name: "German",
  presses: {
    ...US.presses,
    back: [command("ü", "BracketLeft")],
    forward: [],
  },
  yields: { forward: [GERMAN_PLUS] },
};

const LAYOUTS: readonly Layout[] = [
  US,
  AZERTY,
  RUSSIAN_LATIN_UNDER_COMMAND,
  RUSSIAN,
  GERMAN,
];

const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");

const MENU_ROLE_ACCELERATORS: readonly { role: string; press: Press }[] = [
  { role: "undo", press: command("z", "KeyZ") },
  { role: "redo", press: { key: "Z", code: "KeyZ", with: ["meta", "shift"] } },
  { role: "cut", press: command("x", "KeyX") },
  { role: "copy", press: command("c", "KeyC") },
  { role: "paste", press: command("v", "KeyV") },
  {
    role: "pasteAndMatchStyle",
    press: { key: "◊", code: "KeyV", with: ["meta", "alt", "shift"] },
  },
  { role: "selectAll", press: command("a", "KeyA") },
  { role: "reload", press: command("r", "KeyR") },
  {
    role: "forceReload",
    press: { key: "R", code: "KeyR", with: ["meta", "shift"] },
  },
  {
    role: "toggleDevTools",
    press: { key: "ˆ", code: "KeyI", with: ["meta", "alt"] },
  },
  { role: "resetZoom", press: command("0", "Digit0") },
  { role: "zoomIn", press: command("=", "Equal") },
  {
    role: "zoomIn",
    press: { key: "+", code: "Equal", with: ["meta", "shift"] },
  },
  { role: "zoomIn", press: GERMAN_PLUS },
  { role: "zoomOut", press: command("-", "Minus") },
  {
    role: "togglefullscreen",
    press: { key: "f", code: "KeyF", with: ["meta", "control"] },
  },
  { role: "close", press: command("w", "KeyW") },
  ...CLOSE_WINDOW.map((press) => ({ role: "close", press })),
  { role: "minimize", press: command("m", "KeyM") },
  { role: "hide", press: command("h", "KeyH") },
  {
    role: "hideOthers",
    press: { key: "˙", code: "KeyH", with: ["meta", "alt"] },
  },
  { role: "quit", press: command("q", "KeyQ") },
];

const MACOS_SYSTEM_CHORDS: readonly Press[] = [
  command("h", "KeyH"),
  { key: "˙", code: "KeyH", with: ["meta", "alt"] },
  command("m", "KeyM"),
  command("q", "KeyQ"),
  command("Tab", "Tab"),
  { key: "Tab", code: "Tab", with: ["meta", "shift"] },
  command(" ", "Space"),
  { key: " ", code: "Space", with: ["meta", "control"] },
  command("`", "Backquote"),
  { key: "f", code: "KeyF", with: ["meta", "control"] },
  { key: "q", code: "KeyQ", with: ["meta", "control"] },
  { key: "Escape", code: "Escape", with: ["meta", "alt"] },
  { key: "∂", code: "KeyD", with: ["meta", "alt"] },
  { key: "#", code: "Digit3", with: ["meta", "shift"] },
  { key: "$", code: "Digit4", with: ["meta", "shift"] },
  { key: "%", code: "Digit5", with: ["meta", "shift"] },
];

const TERMINAL_CHORDS: readonly Press[] = [
  ...LETTERS.map((letter) => ({
    key: letter,
    code: `Key${letter.toUpperCase()}`,
    with: ["control"] as const,
  })),
  ...LETTERS.map((letter) => ({
    key: letter,
    code: `Key${letter.toUpperCase()}`,
    with: ["alt"] as const,
  })),
  { key: "Escape", code: "Escape", with: [] },
  { key: "Enter", code: "Enter", with: [] },
  { key: "Enter", code: "Enter", with: ["shift"] },
  { key: "Tab", code: "Tab", with: [] },
  { key: "Tab", code: "Tab", with: ["shift"] },
];

function toInput(press: Press): KeyInput {
  return {
    type: "keyDown",
    key: press.key,
    code: press.code,
    meta: press.with.includes("meta"),
    alt: press.with.includes("alt"),
    shift: press.with.includes("shift"),
    control: press.with.includes("control"),
    isAutoRepeat: false,
    isComposing: false,
  };
}

function shortcutsMatching(
  press: Press,
  platform: NodeJS.Platform,
): ShortcutId[] {
  const input = toInput(press);
  return SHORTCUTS.filter((shortcut) =>
    bindingsOn(shortcut, platform).some((binding) =>
      matchesBinding(input, binding),
    ),
  ).map((shortcut) => shortcut.id);
}

function allPresses(): Press[] {
  return [
    ...LAYOUTS.flatMap((layout) => Object.values(layout.presses).flat()),
    ...MENU_ROLE_ACCELERATORS.map(({ press }) => press),
    ...MACOS_SYSTEM_CHORDS,
    ...TERMINAL_CHORDS,
  ];
}

describe.each(PLATFORMS)("the fixed shortcuts on %s", (platform) => {
  describe.each(LAYOUTS)("with the $name layout", ({ presses, yields }) => {
    it("reach every shortcut, each of its chords by its own binding", () => {
      for (const shortcut of SHORTCUTS) {
        const chords = presses[shortcut.id];
        const yielded = yields[shortcut.id] ?? [];
        expect(chords.length + yielded.length).toBe(
          bindingsOn(shortcut, platform).length,
        );
        chords.forEach((press, index) => {
          expect(matchShortcut(toInput(press), platform)).toEqual({
            shortcut,
            index,
          });
        });
      }
    });

    it("leave the menu the keys a shortcut yields on this layout", () => {
      for (const press of Object.values(yields).flat()) {
        expect(matchShortcut(toInput(press), platform)).toBeNull();
      }
    });
  });

  it("never give two shortcuts for one key press", () => {
    for (const press of allPresses()) {
      expect(shortcutsMatching(press, platform).length).toBeLessThanOrEqual(1);
    }
  });

  it("never take a menu role's accelerator, unless the shortcut says it replaces that role", () => {
    for (const { role, press } of MENU_ROLE_ACCELERATORS) {
      const taken = SHORTCUTS.filter((shortcut) =>
        shortcutsMatching(press, platform).includes(shortcut.id),
      );
      for (const shortcut of taken) {
        expect(shortcut.replacesMenuRole).toBe(role);
      }
    }
  });

  it("leave ⇧⌘W to Close Window, which it moved to when ⌘W closes the tab", () => {
    for (const press of CLOSE_WINDOW) {
      expect(shortcutsMatching(press, platform)).toEqual([]);
    }
  });

  it("never take a chord macOS keeps for itself", () => {
    for (const press of MACOS_SYSTEM_CHORDS) {
      expect(shortcutsMatching(press, platform)).toEqual([]);
    }
  });

  it("never take a chord the terminal needs for a shortcut of the main process", () => {
    const decidedInMain = new Set<string>(
      SHORTCUTS.filter((shortcut) => shortcut.route === "main").map(
        (shortcut) => shortcut.id,
      ),
    );
    for (const press of TERMINAL_CHORDS) {
      const taken = shortcutsMatching(press, platform).filter((id) =>
        decidedInMain.has(id),
      );
      expect(taken).toEqual([]);
    }
  });
});

describe("the registry", () => {
  it("leaves Esc to the page", () => {
    const esc = SHORTCUTS.find((shortcut) => shortcut.id === "close");

    expect(esc).toMatchObject({ route: "page" });
  });

  it("gives every shortcut the main process decides a ⌘, so it never takes a key the terminal needs", () => {
    for (const shortcut of SHORTCUTS.filter(
      (entry) => entry.route === "main",
    )) {
      for (const binding of shortcut.darwin) {
        expect(binding.meta).toBe(true);
      }
    }
  });
});
