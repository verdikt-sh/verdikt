import {
  bindingsIn,
  bindingsOn,
  chordOf,
  chordRefusal,
  type Keymap,
  keymapOf,
  pressMatchesBinding,
  type ShortcutChord,
  SHORTCUTS,
  type ShortcutId,
} from "@repo/sdk/electron-bridge";
import { describe, expect, it } from "vitest";

import { type KeyInput, matchShortcut, pressOf } from "./shortcut-matcher.js";

type Modifier = "meta" | "alt" | "shift" | "control";

type Press = { key: string; code: string; with: readonly Modifier[] };

type Layout = {
  name: string;
  presses: Record<ShortcutId, readonly Press[]>;
  yields: Partial<Record<ShortcutId, readonly Press[]>>;
};

type MenuRoleAccelerator = { role: string; press: Press };

type PlatformCase = {
  platform: NodeJS.Platform;
  system: string;
  layouts: readonly Layout[];
  menuRoles: readonly MenuRoleAccelerator[];
  closeWindow: readonly Press[];
  systemChords: readonly Press[];
  terminalChords: readonly Press[];
  mainBinding: { meta: boolean; ctrl: boolean };
  controlShortcuts: readonly ShortcutId[];
};

const DIGIT_CODES = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => `Digit${digit}`);

function command(key: string, code: string): Press {
  return { key, code, with: ["meta"] };
}

function shiftCommand(key: string, code: string): Press {
  return { key, code, with: ["meta", "shift"] };
}

function digits(keys: readonly string[]): Press[] {
  return DIGIT_CODES.map((code, index) => command(keys[index] ?? "", code));
}

const US: Layout = {
  name: "US",
  yields: {},
  presses: {
    "command-menu": [command("k", "KeyK")],
    "label-task": [command("l", "KeyL")],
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
    "answer-question": [{ key: "å", code: "KeyA", with: ["meta", "alt"] }],
    "open-file": [command("t", "KeyT"), command("p", "KeyP")],
    "reopen-tab": [shiftCommand("T", "KeyT")],
    "next-tab": [control("Tab", "Tab"), shiftCommand("}", "BracketRight")],
    "previous-tab": [
      controlShift("Tab", "Tab"),
      shiftCommand("{", "BracketLeft"),
    ],
    "go-to-tab": controlDigits(["1", "2", "3", "4", "5", "6", "7", "8", "9"]),
    "switch-view": [{ key: "Dead", code: "KeyU", with: ["meta", "alt"] }],
    "next-flow-step": [{ key: "Enter", code: "Enter", with: ["meta", "alt"] }],
    "toggle-flow-graph": [{ key: "©", code: "KeyG", with: ["meta", "alt"] }],
    close: [{ key: "Escape", code: "Escape", with: [] }],
    confirm: [command("Enter", "Enter")],
    "copy-in-terminal": [],
    "paste-in-terminal": [],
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
    "next-tab": [control("Tab", "Tab"), shiftCommand("*", "BracketRight")],
    "previous-tab": [
      controlShift("Tab", "Tab"),
      shiftCommand("¨", "BracketLeft"),
    ],
    "go-to-tab": controlDigits(["&", "é", '"', "'", "(", "§", "è", "!", "ç"]),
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
    "label-task": [command("д", "KeyL")],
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
    "answer-question": [{ key: "ф", code: "KeyA", with: ["meta", "alt"] }],
    "open-file": [command("е", "KeyT"), command("з", "KeyP")],
    "reopen-tab": [shiftCommand("Е", "KeyT")],
    "next-tab": [control("Tab", "Tab"), shiftCommand("Ъ", "BracketRight")],
    "previous-tab": [
      controlShift("Tab", "Tab"),
      shiftCommand("Х", "BracketLeft"),
    ],
    "go-to-tab": controlDigits(["1", "2", "3", "4", "5", "6", "7", "8", "9"]),
    "switch-view": [{ key: "г", code: "KeyU", with: ["meta", "alt"] }],
    "next-flow-step": [{ key: "Enter", code: "Enter", with: ["meta", "alt"] }],
    "toggle-flow-graph": [{ key: "п", code: "KeyG", with: ["meta", "alt"] }],
    close: US.presses.close,
    confirm: US.presses.confirm,
    "copy-in-terminal": [],
    "paste-in-terminal": [],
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
    "next-tab": [control("Tab", "Tab"), shiftCommand("*", "BracketRight")],
    "previous-tab": [
      controlShift("Tab", "Tab"),
      shiftCommand("Ü", "BracketLeft"),
    ],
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

const MENU_ROLE_ACCELERATORS: readonly MenuRoleAccelerator[] = [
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

function shortcutsMatching(press: Press, keymap: Keymap): ShortcutId[] {
  const pressed = pressOf(toInput(press));
  return SHORTCUTS.filter((shortcut) =>
    bindingsIn(keymap, shortcut.id).some((binding) =>
      pressMatchesBinding(pressed, binding),
    ),
  ).map((shortcut) => shortcut.id);
}

function control(key: string, code: string): Press {
  return { key, code, with: ["control"] };
}

function controlShift(key: string, code: string): Press {
  return { key, code, with: ["control", "shift"] };
}

function controlDigits(keys: readonly string[]): Press[] {
  return DIGIT_CODES.map((code, index) => control(keys[index] ?? "", code));
}

function altDigits(keys: readonly string[]): Press[] {
  return DIGIT_CODES.map((code, index) => ({
    key: keys[index] ?? "",
    code,
    with: ["control", "alt"],
  }));
}

const LINUX_US: Layout = {
  name: "US",
  yields: {},
  presses: {
    "command-menu": [controlShift("K", "KeyK")],
    "label-task": [controlShift("L", "KeyL")],
    "new-task": [controlShift("N", "KeyN")],
    "toggle-sidebar": [controlShift("B", "KeyB")],
    "toggle-right-panel": [
      { key: "b", code: "KeyB", with: ["control", "alt"] },
    ],
    "open-in-editor": [controlShift("O", "KeyO")],
    "open-in-finder": [{ key: "o", code: "KeyO", with: ["control", "alt"] }],
    "show-file-full-page": [controlShift("Enter", "Enter")],
    settings: [control(",", "Comma")],
    "go-to-task": controlDigits(["1", "2", "3", "4", "5", "6", "7", "8", "9"]),
    back: [controlShift("{", "BracketLeft")],
    forward: [controlShift("}", "BracketRight")],
    find: [controlShift("F", "KeyF")],
    "copy-contents": [
      { key: "C", code: "KeyC", with: ["control", "alt", "shift"] },
    ],
    "copy-path": [{ key: "c", code: "KeyC", with: ["control", "alt"] }],
    "close-tab": [controlShift("W", "KeyW")],
    "answer-question": [{ key: "a", code: "KeyA", with: ["control", "alt"] }],
    "open-file": [controlShift("T", "KeyT"), controlShift("P", "KeyP")],
    "reopen-tab": [
      { key: "T", code: "KeyT", with: ["control", "alt", "shift"] },
    ],
    "next-tab": [control("Tab", "Tab")],
    "previous-tab": [controlShift("Tab", "Tab")],
    "go-to-tab": altDigits(["1", "2", "3", "4", "5", "6", "7", "8", "9"]),
    "switch-view": [{ key: "u", code: "KeyU", with: ["control", "alt"] }],
    "next-flow-step": [
      { key: "Enter", code: "Enter", with: ["control", "alt"] },
    ],
    "toggle-flow-graph": [{ key: "g", code: "KeyG", with: ["control", "alt"] }],
    close: [{ key: "Escape", code: "Escape", with: [] }],
    confirm: [control("Enter", "Enter")],
    "copy-in-terminal": [controlShift("C", "KeyC")],
    "paste-in-terminal": [controlShift("V", "KeyV")],
    "mark-unread": [{ key: "u", code: "KeyU", with: [] }],
  },
};

const LINUX_AZERTY: Layout = {
  name: "French AZERTY",
  yields: {},
  presses: {
    ...LINUX_US.presses,
    settings: [control(",", "KeyM")],
    "go-to-task": controlDigits(["&", "é", '"', "'", "(", "-", "è", "_", "ç"]),
    back: [controlShift("¨", "BracketLeft")],
    forward: [controlShift("£", "BracketRight")],
    "close-tab": [controlShift("W", "KeyZ")],
    "go-to-tab": altDigits(["&", "é", '"', "'", "(", "-", "è", "_", "ç"]),
  },
};

const LINUX_RUSSIAN: Layout = {
  name: "Russian, Cyrillic",
  yields: {},
  presses: {
    ...LINUX_US.presses,
    "command-menu": [controlShift("Л", "KeyK")],
    "label-task": [controlShift("Д", "KeyL")],
    "new-task": [controlShift("Т", "KeyN")],
    "toggle-sidebar": [controlShift("И", "KeyB")],
    "toggle-right-panel": [
      { key: "и", code: "KeyB", with: ["control", "alt"] },
    ],
    "open-in-editor": [controlShift("Щ", "KeyO")],
    "open-in-finder": [{ key: "щ", code: "KeyO", with: ["control", "alt"] }],
    settings: [control("б", "Comma")],
    back: [controlShift("Х", "BracketLeft")],
    forward: [controlShift("Ъ", "BracketRight")],
    find: [controlShift("А", "KeyF")],
    "copy-contents": [
      { key: "С", code: "KeyC", with: ["control", "alt", "shift"] },
    ],
    "copy-path": [{ key: "с", code: "KeyC", with: ["control", "alt"] }],
    "close-tab": [controlShift("Ц", "KeyW")],
    "open-file": [controlShift("Е", "KeyT"), controlShift("З", "KeyP")],
    "reopen-tab": [
      { key: "Е", code: "KeyT", with: ["control", "alt", "shift"] },
    ],
    "switch-view": [{ key: "г", code: "KeyU", with: ["control", "alt"] }],
    "next-flow-step": [
      { key: "Enter", code: "Enter", with: ["control", "alt"] },
    ],
    "toggle-flow-graph": [{ key: "п", code: "KeyG", with: ["control", "alt"] }],
    "copy-in-terminal": [controlShift("С", "KeyC")],
    "paste-in-terminal": [controlShift("М", "KeyV")],
    "mark-unread": [{ key: "г", code: "KeyU", with: [] }],
  },
};

const LINUX_LAYOUTS: readonly Layout[] = [
  LINUX_US,
  LINUX_AZERTY,
  LINUX_RUSSIAN,
];

const LINUX_MENU_ROLE_ACCELERATORS: readonly MenuRoleAccelerator[] = [
  { role: "undo", press: control("z", "KeyZ") },
  { role: "redo", press: controlShift("Z", "KeyZ") },
  { role: "redo", press: control("y", "KeyY") },
  { role: "cut", press: control("x", "KeyX") },
  { role: "copy", press: control("c", "KeyC") },
  { role: "paste", press: control("v", "KeyV") },
  { role: "selectAll", press: control("a", "KeyA") },
  { role: "reload", press: control("r", "KeyR") },
  { role: "forceReload", press: controlShift("R", "KeyR") },
  { role: "toggleDevTools", press: controlShift("I", "KeyI") },
  { role: "resetZoom", press: control("0", "Digit0") },
  { role: "zoomIn", press: control("=", "Equal") },
  { role: "zoomIn", press: controlShift("+", "Equal") },
  { role: "zoomOut", press: control("-", "Minus") },
  { role: "togglefullscreen", press: { key: "F11", code: "F11", with: [] } },
  { role: "close", press: controlShift("Q", "KeyQ") },
  { role: "minimize", press: control("m", "KeyM") },
  { role: "quit", press: control("q", "KeyQ") },
];

const GNOME_SYSTEM_CHORDS: readonly Press[] = [
  { key: "t", code: "KeyT", with: ["control", "alt"] },
  { key: "Delete", code: "Delete", with: ["control", "alt"] },
  { key: "l", code: "KeyL", with: ["control", "alt"] },
  { key: "ArrowLeft", code: "ArrowLeft", with: ["control", "alt"] },
  { key: "ArrowRight", code: "ArrowRight", with: ["control", "alt"] },
  { key: "ArrowUp", code: "ArrowUp", with: ["control", "alt"] },
  { key: "ArrowDown", code: "ArrowDown", with: ["control", "alt"] },
  { key: "Tab", code: "Tab", with: ["alt"] },
  { key: "Tab", code: "Tab", with: ["alt", "shift"] },
  { key: "F4", code: "F4", with: ["alt"] },
  { key: "F2", code: "F2", with: ["alt"] },
  { key: "a", code: "KeyA", with: ["meta"] },
  { key: "l", code: "KeyL", with: ["meta"] },
  { key: "v", code: "KeyV", with: ["meta"] },
  { key: " ", code: "Space", with: ["meta"] },
];

const LINUX_TERMINAL_CHORDS: readonly Press[] = [
  ...TERMINAL_CHORDS,
  control("[", "BracketLeft"),
  control("]", "BracketRight"),
  control("\\", "Backslash"),
  control(" ", "Space"),
  control("ArrowLeft", "ArrowLeft"),
  control("ArrowRight", "ArrowRight"),
  control("Backspace", "Backspace"),
  control("Delete", "Delete"),
  controlShift("_", "Minus"),
  controlShift("_", "Slash"),
  controlShift("@", "Digit2"),
];

const PLATFORM_CASES: readonly PlatformCase[] = [
  {
    platform: "darwin",
    system: "macOS",
    layouts: LAYOUTS,
    menuRoles: MENU_ROLE_ACCELERATORS,
    closeWindow: CLOSE_WINDOW,
    systemChords: MACOS_SYSTEM_CHORDS,
    terminalChords: TERMINAL_CHORDS,
    mainBinding: { meta: true, ctrl: false },
    controlShortcuts: ["next-tab", "previous-tab", "go-to-tab"],
  },
  {
    platform: "linux",
    system: "GNOME",
    layouts: LINUX_LAYOUTS,
    menuRoles: LINUX_MENU_ROLE_ACCELERATORS,
    closeWindow: [controlShift("Q", "KeyQ")],
    systemChords: GNOME_SYSTEM_CHORDS,
    terminalChords: LINUX_TERMINAL_CHORDS,
    mainBinding: { meta: false, ctrl: true },
    controlShortcuts: [],
  },
];

function allPresses(platformCase: PlatformCase): Press[] {
  return [
    ...platformCase.layouts.flatMap((layout) =>
      Object.values(layout.presses).flat(),
    ),
    ...platformCase.menuRoles.map(({ press }) => press),
    ...platformCase.systemChords,
    ...platformCase.terminalChords,
  ];
}

describe.each(PLATFORM_CASES)(
  "the fixed shortcuts on $platform",
  (platformCase) => {
    const { platform } = platformCase;
    const keymap = keymapOf(platform, {});

    describe.each(platformCase.layouts)(
      "with the $name layout",
      ({ presses, yields }) => {
        it("reach every shortcut, each of its chords by its own binding", () => {
          for (const shortcut of SHORTCUTS) {
            const chords = presses[shortcut.id];
            const yielded = yields[shortcut.id] ?? [];
            expect(chords.length + yielded.length).toBe(
              bindingsOn(shortcut, platform).length,
            );
            chords.forEach((press, index) => {
              expect(matchShortcut(toInput(press), keymap)).toEqual({
                shortcut,
                index,
              });
            });
          }
        });

        it("leave the menu the keys a shortcut yields on this layout", () => {
          for (const press of Object.values(yields).flat()) {
            expect(matchShortcut(toInput(press), keymap)).toBeNull();
          }
        });
      },
    );

    it("never give two shortcuts for one key press", () => {
      for (const press of allPresses(platformCase)) {
        expect(shortcutsMatching(press, keymap).length).toBeLessThanOrEqual(1);
      }
    });

    it("never take a menu role's accelerator, unless the shortcut says it replaces that role", () => {
      for (const { role, press } of platformCase.menuRoles) {
        const taken = SHORTCUTS.filter((shortcut) =>
          shortcutsMatching(press, keymap).includes(shortcut.id),
        );
        for (const shortcut of taken) {
          expect([shortcut.id, role]).toEqual(["close-tab", "close"]);
        }
      }
    });

    it("leave Close Window the chord it moved to when the tab took its own", () => {
      for (const press of platformCase.closeWindow) {
        expect(shortcutsMatching(press, keymap)).toEqual([]);
      }
    });

    it(`never take a chord ${platformCase.system} keeps for itself`, () => {
      for (const press of platformCase.systemChords) {
        expect(shortcutsMatching(press, keymap)).toEqual([]);
      }
    });

    it("never take a chord the terminal needs for a shortcut of the main process", () => {
      const decidedInMain = new Set<string>(
        SHORTCUTS.filter((shortcut) => shortcut.route === "main").map(
          (shortcut) => shortcut.id,
        ),
      );
      for (const press of platformCase.terminalChords) {
        const taken = shortcutsMatching(press, keymap).filter((id) =>
          decidedInMain.has(id),
        );
        expect(taken).toEqual([]);
      }
    });

    it("give every shortcut the main process decides the platform's own modifier, or Ctrl alone to the shortcuts named for it, so it never takes a key the terminal needs", () => {
      const { mainBinding, controlShortcuts } = platformCase;
      const onControl = new Set<string>(controlShortcuts);
      for (const shortcut of SHORTCUTS.filter(
        (entry) => entry.route === "main",
      )) {
        const allowed = onControl.has(shortcut.id)
          ? [mainBinding, { meta: false, ctrl: true }]
          : [mainBinding];
        for (const binding of bindingsOn(shortcut, platform)) {
          expect(allowed).toContainEqual({
            meta: binding.meta,
            ctrl: binding.ctrl,
          });
        }
      }
    });
  },
);

type Characters = Readonly<Record<string, readonly [string, string]>>;

const US_CHARACTERS: Characters = {
  ...Object.fromEntries(
    LETTERS.map((letter) => [
      `Key${letter.toUpperCase()}`,
      [letter, letter.toUpperCase()] as const,
    ]),
  ),
  Digit0: ["0", ")"],
  Digit1: ["1", "!"],
  Digit2: ["2", "@"],
  Digit6: ["6", "^"],
  BracketLeft: ["[", "{"],
  BracketRight: ["]", "}"],
  Slash: ["/", "?"],
  Backslash: ["\\", "|"],
  Semicolon: [";", ":"],
  Quote: ["'", '"'],
  Backquote: ["`", "~"],
  Minus: ["-", "_"],
  Equal: ["=", "+"],
  Period: [".", ">"],
  Comma: [",", "<"],
};

const AZERTY_CHARACTERS: Characters = {
  ...US_CHARACTERS,
  KeyA: ["q", "Q"],
  KeyQ: ["a", "A"],
  KeyW: ["z", "Z"],
  KeyZ: ["w", "W"],
  KeyM: [",", "?"],
  Digit0: ["à", "0"],
  Digit1: ["&", "1"],
  Digit2: ["é", "2"],
  Digit6: ["§", "6"],
  BracketLeft: ["^", "¨"],
  BracketRight: ["$", "*"],
  Slash: ["=", "+"],
  Backslash: ["`", "£"],
  Semicolon: ["m", "M"],
  Quote: ["ù", "%"],
  Backquote: ["<", ">"],
  Minus: [")", "°"],
  Equal: ["-", "_"],
  Period: [":", "/"],
  Comma: [";", "."],
};

const GERMAN_CHARACTERS: Characters = {
  ...US_CHARACTERS,
  KeyY: ["z", "Z"],
  KeyZ: ["y", "Y"],
  Digit0: ["0", "="],
  Digit2: ["2", '"'],
  Digit6: ["6", "&"],
  BracketLeft: ["ü", "Ü"],
  BracketRight: ["+", "*"],
  Slash: ["-", "_"],
  Backslash: ["#", "'"],
  Semicolon: ["ö", "Ö"],
  Quote: ["ä", "Ä"],
  Backquote: ["<", ">"],
  Minus: ["ß", "?"],
  Equal: ["´", "`"],
  Period: [".", ":"],
  Comma: [",", ";"],
};

const RUSSIAN_CHARACTERS: Characters = {
  ...US_CHARACTERS,
  ...Object.fromEntries(
    [..."йцукенгшщзфывапролдячсмить"].map((typed, index) => [
      `Key${[..."QWERTYUIOPASDFGHJKLZXCVBNM"][index] ?? ""}`,
      [typed, typed.toUpperCase()] as const,
    ]),
  ),
  BracketLeft: ["х", "Х"],
  BracketRight: ["ъ", "Ъ"],
  Semicolon: ["ж", "Ж"],
  Quote: ["э", "Э"],
  Backquote: ["]", "["],
  Slash: [".", ","],
  Period: ["ю", "Ю"],
  Comma: ["б", "Б"],
};

const PLUS_UNSHIFTED: Characters = {
  ...US_CHARACTERS,
  Digit0: ["0", "="],
  Digit2: ["2", '"'],
  Digit6: ["6", "&"],
  BracketRight: ["+", "*"],
  Slash: ["-", "_"],
  Backquote: ["<", ">"],
  Minus: ["'", "?"],
  Period: [".", ":"],
  Comma: [",", ";"],
};

const SPANISH_CHARACTERS: Characters = {
  ...PLUS_UNSHIFTED,
  BracketLeft: ["`", "^"],
  Backslash: ["ç", "Ç"],
  Semicolon: ["ñ", "Ñ"],
  Quote: ["´", "¨"],
  Equal: ["¡", "¿"],
};

const ITALIAN_CHARACTERS: Characters = {
  ...PLUS_UNSHIFTED,
  BracketLeft: ["è", "é"],
  Backslash: ["ù", "§"],
  Semicolon: ["ò", "ç"],
  Quote: ["à", "°"],
  Equal: ["ì", "^"],
};

const SWEDISH_CHARACTERS: Characters = {
  ...PLUS_UNSHIFTED,
  BracketLeft: ["å", "Å"],
  BracketRight: ["¨", "^"],
  Backslash: ["'", "*"],
  Semicolon: ["ö", "Ö"],
  Quote: ["ä", "Ä"],
  Minus: ["+", "?"],
  Equal: ["´", "`"],
};

const CHARACTERS: readonly { name: string; characters: Characters }[] = [
  { name: "US", characters: US_CHARACTERS },
  { name: "French AZERTY", characters: AZERTY_CHARACTERS },
  { name: "German", characters: GERMAN_CHARACTERS },
  { name: "Spanish", characters: SPANISH_CHARACTERS },
  { name: "Italian", characters: ITALIAN_CHARACTERS },
  { name: "Swedish", characters: SWEDISH_CHARACTERS },
  { name: "Russian", characters: RUSSIAN_CHARACTERS },
];

function everyPress(
  characters: Characters,
  mains: readonly Modifier[],
): Press[] {
  return Object.entries(characters).flatMap(([code, [plain, shifted]]) => [
    ...mains.flatMap((main): Press[] => [
      { key: plain, code, with: [main] },
      { key: shifted, code, with: [main, "shift"] },
      { key: "Dead", code, with: [main, "alt"] },
      { key: "Dead", code, with: [main, "alt", "shift"] },
    ]),
    { key: plain, code, with: ["meta", "control"] },
    { key: shifted, code, with: ["meta", "control", "shift"] },
  ]);
}

type Recorded = { press: Press; characters: Characters };

function chordRecorded({ press, characters }: Recorded): ShortcutChord {
  const label = characters[press.code]?.[0] ?? null;
  return chordOf(pressOf(toInput(press)), label);
}

function givenToTheMenu(recorded: Recorded, platform: string): Keymap {
  return keymapOf(platform, {
    [platform]: { "command-menu": [chordRecorded(recorded)] },
  });
}

describe.each(PLATFORM_CASES)(
  "a chord the user records on $platform",
  (platformCase) => {
    const { platform, mainBinding } = platformCase;
    const mains: readonly Modifier[] = mainBinding.meta
      ? ["meta", "control"]
      : ["control"];
    const defaults = keymapOf(platform, {});
    const everyLayout = [
      ...CHARACTERS.flatMap(({ characters }) => everyPress(characters, mains)),
      ...allPresses(platformCase),
    ].filter(
      (press, index, all) =>
        all.findIndex(
          (other) => JSON.stringify(other) === JSON.stringify(press),
        ) === index,
    );

    const pressesOfOthers = everyLayout.filter((press) =>
      shortcutsMatching(press, defaults).some((id) => id !== "command-menu"),
    );

    function recordable(characters: Characters): Press[] {
      return everyPress(characters, mains).filter(
        (press) =>
          chordRefusal(pressOf(toInput(press)), platform) === null &&
          shortcutsMatching(press, defaults).length === 0 &&
          shortcutsMatching(
            press,
            givenToTheMenu({ press, characters }, platform),
          ).length > 0,
      );
    }

    it.each(CHARACTERS)(
      "is refused, used by a command, or fires the command it was given, on the $name layout",
      ({ characters }) => {
        const lost = everyPress(characters, mains).filter((press) => {
          const pressed = pressOf(toInput(press));
          const [owner] = shortcutsMatching(press, defaults);
          const own = SHORTCUTS.some((shortcut) =>
            bindingsOn(shortcut, platform).some((binding) => {
              const chord = chordRecorded({ press, characters });
              return (
                chord.code === binding.code &&
                chord.meta === binding.meta &&
                chord.ctrl === binding.ctrl &&
                chord.alt === binding.alt &&
                chord.shift === binding.shift
              );
            }),
          );
          return (
            chordRefusal(pressed, platform) === null &&
            owner === undefined &&
            !own &&
            matchShortcut(
              toInput(press),
              givenToTheMenu({ press, characters }, platform),
            )?.shortcut.id !== "command-menu"
          );
        });

        expect(lost).toEqual([]);
        expect(recordable(characters).length).toBeGreaterThan(20);
      },
    );

    it.each(CHARACTERS)(
      "recorded on the $name layout, never shares a key press with another command on any layout, nor takes one the menu, the system or the terminal keeps",
      ({ characters }) => {
        const keptPresses = [
          ...platformCase.menuRoles
            .filter(({ role }) => role !== "close")
            .map(({ press }) => press),
          ...platformCase.closeWindow,
          ...platformCase.systemChords,
          ...platformCase.terminalChords,
        ];
        const shared: unknown[] = [];
        for (const recorded of recordable(characters)) {
          const keymap = givenToTheMenu(
            { press: recorded, characters },
            platform,
          );
          for (const press of pressesOfOthers) {
            const matching = shortcutsMatching(press, keymap);
            if (matching.length > 1) {
              shared.push(JSON.stringify([recorded, press, matching]));
            }
          }
          for (const press of keptPresses) {
            expect(shortcutsMatching(press, keymap)).not.toContain(
              "command-menu",
            );
          }
        }

        expect(shared).toEqual([]);
      },
    );

    it("is refused when the menu, the system or the terminal keeps it", () => {
      const keptPresses = [
        ...platformCase.menuRoles
          .filter(({ role }) => role !== "close")
          .map(({ press }) => press),
        ...platformCase.closeWindow,
        ...platformCase.systemChords,
        ...platformCase.terminalChords,
      ];

      expect(
        keptPresses.filter(
          (press) => chordRefusal(pressOf(toInput(press)), platform) === null,
        ),
      ).toEqual([]);
    });
  },
);

describe("the registry", () => {
  it("leaves Esc to the page", () => {
    const esc = SHORTCUTS.find((shortcut) => shortcut.id === "close");

    expect(esc).toMatchObject({ route: "page" });
  });
});
