import { describe, expect, it } from "vitest";

import {
  bindingsIn,
  chordOf,
  chordRefusal,
  decidedInMain,
  isKeyPress,
  keymapOf,
  changesOn,
  shareChord,
  shortcutPressed,
  yieldsToTerminal,
} from "./keymap.js";
import type { ShortcutChord } from "./preference.contract.js";
import { bindingsOn, type KeyPress, SHORTCUTS } from "./shortcuts.js";

type Modifier = "meta" | "ctrl" | "alt" | "shift";

function press(key: string, code: string, ...modifiers: Modifier[]): KeyPress {
  return {
    key,
    code,
    meta: modifiers.includes("meta"),
    ctrl: modifiers.includes("ctrl"),
    alt: modifiers.includes("alt"),
    shift: modifiers.includes("shift"),
  };
}

function chord(
  key: string,
  code: string,
  ...modifiers: Modifier[]
): ShortcutChord {
  return chordOf(press(key, code, ...modifiers), null);
}

const COMMAND_J = chord("j", "KeyJ", "meta");
const COMMAND_K = chord("k", "KeyK", "meta");

function firedBy(pressed: KeyPress, ...from: Parameters<typeof keymapOf>) {
  return shortcutPressed(pressed, keymapOf(...from))?.shortcut.id ?? null;
}

describe("keymapOf", () => {
  it("holds the default chords of every shortcut while the user changed none", () => {
    for (const platform of ["darwin", "linux"]) {
      const keymap = keymapOf(platform, {});

      for (const shortcut of SHORTCUTS) {
        expect(bindingsIn(keymap, shortcut.id)).toEqual(
          bindingsOn(shortcut, platform),
        );
      }
    }
  });

  it("gives a shortcut the chords the user chose, none when they cleared it, and leaves the other platform alone", () => {
    const changes = {
      darwin: { "command-menu": [COMMAND_J], find: [] },
    };

    const keymap = keymapOf("darwin", changes);
    expect(bindingsIn(keymap, "command-menu")).toEqual([
      { ...COMMAND_J, yieldsTo: [], yieldsToTerminal: false },
    ]);
    expect(bindingsIn(keymap, "find")).toEqual([]);
    expect(firedBy(press("k", "KeyK", "meta"), "darwin", changes)).toBeNull();
    expect(keymapOf("linux", changes)).toEqual(keymapOf("linux", {}));
  });

  it("ignores an unknown shortcut, a fixed one and a chord that cannot be one", () => {
    const keymap = keymapOf("darwin", {
      darwin: {
        "launch-rockets": [COMMAND_J],
        toString: [COMMAND_J],
        close: [COMMAND_J],
        find: [chord("q", "KeyQ", "meta")],
        "new-task": [chord("a", "KeyA")],
      },
    });

    expect(keymap).toEqual(keymapOf("darwin", {}));
  });

  it("keeps the usable chords of a shortcut when another of its chords is not", () => {
    const keymap = keymapOf("darwin", {
      darwin: { find: [chord("q", "KeyQ", "meta"), COMMAND_J] },
    });

    expect(bindingsIn(keymap, "find")).toEqual([
      { ...COMMAND_J, yieldsTo: [], yieldsToTerminal: false },
    ]);
  });

  it("never lets two commands share a chord, whatever the preference holds", () => {
    const taken = keymapOf("darwin", { darwin: { find: [COMMAND_K] } });
    expect(bindingsIn(taken, "command-menu")).toEqual([]);
    expect(shortcutPressed(press("k", "KeyK", "meta"), taken)).toMatchObject({
      shortcut: { id: "find" },
    });

    const twice = keymapOf("darwin", {
      darwin: { find: [COMMAND_J], "new-task": [COMMAND_J] },
    });
    expect(bindingsIn(twice, "find")).toHaveLength(1);
    expect(bindingsIn(twice, "new-task")).toEqual(
      bindingsIn(keymapOf("darwin", {}), "new-task"),
    );

    const fixed = keymapOf("darwin", {
      darwin: { find: [chord("1", "Digit1", "meta")] },
    });
    expect(firedBy(press("1", "Digit1", "meta"), "darwin", {})).toBe(
      "go-to-task",
    );
    expect(bindingsIn(fixed, "find")).toEqual(
      bindingsIn(keymapOf("darwin", {}), "find"),
    );
  });

  it("lets two commands swap their chords", () => {
    const keymap = keymapOf("darwin", {
      darwin: {
        find: [COMMAND_K],
        "command-menu": [chord("f", "KeyF", "meta")],
      },
    });

    expect(shortcutPressed(press("k", "KeyK", "meta"), keymap)).toMatchObject({
      shortcut: { id: "find" },
    });
    expect(shortcutPressed(press("f", "KeyF", "meta"), keymap)).toMatchObject({
      shortcut: { id: "command-menu" },
    });
  });

  it("keeps a chord recorded on a key that types + there, which the menu keeps for its own character alone", () => {
    const german = chordOf(press("*", "BracketRight", "meta", "shift"), "+");
    const keymap = keymapOf("darwin", { darwin: { "copy-path": [german] } });

    expect(bindingsIn(keymap, "copy-path")).toEqual([
      expect.objectContaining({ key: "+", code: "BracketRight" }),
    ]);
    expect(
      shortcutPressed(press("+", "BracketRight", "meta", "shift"), keymap),
    ).toBeNull();
  });

  it("fires a chord that types +, where no zoom has its modifiers", () => {
    const zoomless = press("+", "Equal", "meta", "ctrl", "shift");

    expect(
      firedBy(zoomless, "darwin", {
        darwin: { "copy-path": [chordOf(zoomless, "=")] },
      }),
    ).toBe("copy-path");
  });

  it("holds nothing on a platform the registry has no chords for", () => {
    expect(changesOn("win32", { darwin: { find: [] } })).toEqual({});
    expect(
      firedBy(press("k", "KeyK", "ctrl"), "win32", { darwin: { find: [] } }),
    ).toBeNull();
  });
});

describe("chordOf", () => {
  it("follows a letter where the layout types it, and a digit, an arrow or a named key by its place", () => {
    expect(chord("w", "KeyZ", "meta")).toMatchObject({
      key: "w",
      code: "KeyW",
      match: "key",
    });
    expect(chord("&", "Digit1", "meta", "alt")).toMatchObject({
      key: "1",
      code: "Digit1",
      match: "code",
    });
    expect(chord("Enter", "Enter", "meta", "shift")).toMatchObject({
      key: "Enter",
      match: "code",
    });
  });

  it("reads the US letter of a key under Cyrillic, so the chord holds on a Latin layout", () => {
    expect(chord("о", "KeyJ", "meta")).toEqual(COMMAND_J);
  });

  it("keeps a chord with ⌥ by its place, whatever character ⌥ types", () => {
    expect(chord("∆", "KeyJ", "meta", "alt")).toMatchObject({
      key: "j",
      code: "KeyJ",
      match: "code",
    });
  });

  it("names a key matched by its place as the layout does when it is known", () => {
    expect(
      chordOf(press("ü", "BracketLeft", "meta", "alt"), "ü"),
    ).toMatchObject({ key: "ü", code: "BracketLeft", match: "code" });
    expect(chord("^", "BracketLeft", "meta")).toMatchObject({ key: "^" });
    expect(chord("Dead", "BracketLeft", "meta", "alt")).toMatchObject({
      key: "[",
    });
  });
});

describe("chordRefusal", () => {
  it("asks for the main modifier", () => {
    expect(chordRefusal(press("a", "KeyA"), "darwin")).toBe("modifier");
    expect(chordRefusal(press("a", "KeyA", "ctrl"), "darwin")).toBe("modifier");
    expect(chordRefusal(press("å", "KeyA", "alt"), "linux")).toBe("modifier");
    expect(chordRefusal(press("Tab", "Tab", "ctrl"), "darwin")).toBeNull();
  });

  it("says who keeps a chord: the system, the menu, or the terminal under Ctrl on Linux", () => {
    expect(chordRefusal(press("q", "KeyQ", "meta"), "darwin")).toBe("system");
    expect(chordRefusal(press("c", "KeyC", "meta"), "darwin")).toBe("menu");
    expect(chordRefusal(press("c", "KeyC", "ctrl"), "linux")).toBe("terminal");
    for (const [key, code] of [
      ["_", "Minus"],
      ["_", "Slash"],
      ["@", "Digit2"],
    ] as const) {
      const typed = press(key, code, "ctrl", "shift");
      expect(chordRefusal(typed, "linux")).toBe("terminal");
    }
    expect(chordRefusal(press("Q", "KeyQ", "ctrl", "shift"), "linux")).toBe(
      "menu",
    );
    expect(chordRefusal(press("k", "KeyK", "meta", "ctrl"), "linux")).toBe(
      "system",
    );
  });

  it("refuses a key no chord can hold", () => {
    expect(chordRefusal(press("Dead", "", "meta"), "darwin")).toBe("key");
    expect(
      chordRefusal(press("AudioVolumeUp", "AudioVolumeUp", "meta"), "darwin"),
    ).toBe("key");
  });

  it("leaves every default chord the user may change within reach", () => {
    for (const platform of ["darwin", "linux"]) {
      for (const shortcut of SHORTCUTS.filter(({ editable }) => editable)) {
        for (const binding of bindingsOn(shortcut, platform)) {
          expect([shortcut.id, chordRefusal(binding, platform)]).toEqual([
            shortcut.id,
            null,
          ]);
        }
      }
    }
  });
});

it("compares two chords by their modifiers and their key's place", () => {
  expect(shareChord(COMMAND_K, chord("k", "KeyK", "meta"))).toBe(true);
  expect(shareChord(COMMAND_K, COMMAND_J)).toBe(false);
  expect(shareChord(COMMAND_K, chord("k", "KeyK", "meta", "alt"))).toBe(false);
});

it("knows a key press from anything else", () => {
  expect(isKeyPress(press("k", "KeyK", "meta"))).toBe(true);
  for (const value of [null, "k", {}, { ...press("k", "KeyK"), meta: 1 }]) {
    expect(isKeyPress(value)).toBe(false);
  }
});

describe("a chord that yields to the terminal", () => {
  const keymap = keymapOf("darwin", {});

  it.each([
    { name: "⌃-", id: "back", pressed: press("-", "Minus", "ctrl") },
    {
      name: "⌃⇧-",
      id: "forward",
      pressed: press("_", "Minus", "ctrl", "shift"),
    },
    {
      name: "⌃- of a German keyboard",
      id: "back",
      pressed: press("-", "Slash", "ctrl"),
    },
    {
      name: "⌃⇧- of a French keyboard",
      id: "forward",
      pressed: press("_", "Equal", "ctrl", "shift"),
    },
  ])("$name is left to the page as $id", ({ id, pressed }) => {
    const found = shortcutPressed(pressed, keymap);

    expect(found).toMatchObject({ shortcut: { id }, index: 1 });
    expect(found !== null && yieldsToTerminal(found, keymap)).toBe(true);
    expect(found !== null && decidedInMain(found, keymap)).toBe(false);
  });

  it("is not the first chord of its shortcut, which the main process decides", () => {
    for (const pressed of [
      press("[", "BracketLeft", "meta"),
      press("]", "BracketRight", "meta"),
    ]) {
      const found = shortcutPressed(pressed, keymap);

      expect(found?.index).toBe(0);
      expect(found !== null && yieldsToTerminal(found, keymap)).toBe(false);
      expect(found !== null && decidedInMain(found, keymap)).toBe(true);
    }
  });

  it.each([
    { name: "⌃-", pressed: press("-", "Minus", "ctrl") },
    { name: "⌃⇧-", pressed: press("_", "Minus", "ctrl", "shift") },
    {
      name: "⌃⇧- of a German keyboard",
      pressed: press("_", "Slash", "ctrl", "shift"),
    },
  ])("yields too when the user gives $name to another command", (given) => {
    const own = keymapOf("darwin", {
      darwin: { find: [chordOf(given.pressed, "-")] },
    });
    const found = shortcutPressed(given.pressed, own);

    expect(chordRefusal(given.pressed, "darwin")).toBeNull();
    expect(found?.shortcut.id).toBe("find");
    expect(found !== null && yieldsToTerminal(found, own)).toBe(true);
  });

  it("still yields once another command took the first chord", () => {
    const taken = keymapOf("darwin", {
      darwin: {
        find: [chord("[", "BracketLeft", "meta")],
        back: [chord("-", "Minus", "ctrl")],
      },
    });
    const found = shortcutPressed(press("-", "Minus", "ctrl"), taken);

    expect(found).toMatchObject({ shortcut: { id: "back" }, index: 0 });
    expect(found !== null && yieldsToTerminal(found, taken)).toBe(true);
  });
});
