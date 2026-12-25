import {
  bindingsIn,
  chordOf,
  type KeyPress,
  keymapOf,
  type ShortcutId,
  type ShortcutOverrides,
  SHORTCUTS,
} from "@repo/sdk/electron-bridge";
import { describe, expect, it } from "vitest";

import {
  defaultsOf,
  isChanged,
  listedOn,
  ownerOf,
  refusalWords,
  shortcutMatches,
  type WantedChords,
  withChords,
  withDefaults,
} from "~/features/settings/lib/shortcut-changes";

function command(key: string, code: string): KeyPress {
  return { key, code, meta: true, alt: false, shift: false, ctrl: false };
}

const COMMAND_J = command("j", "KeyJ");
const COMMAND_K = command("k", "KeyK");

function wanted(id: ShortcutId, press: KeyPress): WantedChords {
  return { id, chords: [chordOf(press, null)], press };
}

function given(
  overrides: ShortcutOverrides,
  change: WantedChords,
): ShortcutOverrides {
  return withChords(overrides, {
    keymap: keymapOf("darwin", overrides),
    wanted: change,
  });
}

function idsOn(platform: string): ShortcutId[] {
  return listedOn(platform).map(({ id }) => id);
}

function found(query: string, platform = "darwin"): string[] {
  const keymap = keymapOf(platform, {});
  return listedOn(platform)
    .filter((shortcut) => shortcutMatches(shortcut, { query, keymap }))
    .map(({ id }) => id);
}

describe("withChords", () => {
  it("keeps only what differs from the defaults", () => {
    const changed = given({}, wanted("command-menu", COMMAND_J));
    expect(changed).toEqual({
      darwin: { "command-menu": [chordOf(COMMAND_J, null)] },
    });

    expect(given(changed, wanted("command-menu", COMMAND_K))).toEqual({});
  });

  it("takes the chord from the command that had it, which keeps its others", () => {
    const changed = given({}, wanted("find", command("t", "KeyT")));

    expect(Object.keys(changed.darwin ?? {}).toSorted()).toEqual([
      "find",
      "open-file",
    ]);
    const keymap = keymapOf("darwin", changed);
    expect(
      bindingsIn(keymap, "open-file").map((binding) => binding.key),
    ).toEqual(["p"]);

    expect(
      given({}, wanted("find", COMMAND_K)).darwin?.["command-menu"],
    ).toEqual([]);
  });

  it("leaves the other platform's changes and an id it does not know as they are", () => {
    const overrides = {
      linux: { find: [] },
      darwin: { "of-a-later-version": [] },
    };

    expect(given(overrides, { id: "back", chords: [], press: null })).toEqual({
      linux: { find: [] },
      darwin: { "of-a-later-version": [], back: [] },
    });
  });

  it("leaves no two commands on a chord, whatever is recorded, cleared or reset", () => {
    let overrides: ShortcutOverrides = {};
    for (const { id } of SHORTCUTS.filter(({ editable }) => editable)) {
      overrides = given(overrides, wanted(id, COMMAND_J));
      overrides = given(overrides, defaultsOf(id, "darwin"));
      overrides = given(overrides, wanted(id, COMMAND_K));
      const chords = SHORTCUTS.flatMap((shortcut) =>
        bindingsIn(keymapOf("darwin", overrides), shortcut.id).map((binding) =>
          JSON.stringify([
            binding.code,
            binding.meta,
            binding.alt,
            binding.shift,
            binding.ctrl,
          ]),
        ),
      );
      expect(new Set(chords).size).toBe(chords.length);
    }
  });
});

describe("ownerOf", () => {
  it("names the command that has the chord, never the one that asks for it", () => {
    const keymap = keymapOf("darwin", {});

    expect(ownerOf({ keymap, wanted: wanted("find", COMMAND_K) })?.id).toBe(
      "command-menu",
    );
    expect(
      ownerOf({ keymap, wanted: wanted("command-menu", COMMAND_K) }),
    ).toBeNull();
    expect(ownerOf({ keymap, wanted: wanted("find", COMMAND_J) })).toBeNull();
  });

  it("finds a command that answers the same key on this layout, though its chord sits elsewhere", () => {
    expect(
      ownerOf({
        keymap: keymapOf("darwin", {}),
        wanted: wanted("find", command("/", "BracketLeft")),
      })?.id,
    ).toBe("back");
  });

  it("finds who took a default chord before it is given back", () => {
    const keymap = keymapOf("darwin", given({}, wanted("find", COMMAND_K)));

    expect(
      ownerOf({ keymap, wanted: defaultsOf("command-menu", "darwin") })?.id,
    ).toBe("find");
  });
});

it("puts every shortcut of this platform back, and only those", () => {
  const overrides = { darwin: { find: [] }, linux: { find: [] } };

  expect(isChanged("find", { platform: "darwin", overrides })).toBe(true);
  expect(isChanged("back", { platform: "darwin", overrides })).toBe(false);
  expect(withDefaults(overrides, "darwin")).toEqual({ linux: { find: [] } });
});

it("lists the terminal's copy and paste on Linux alone", () => {
  expect(idsOn("darwin")).not.toContain("copy-in-terminal");
  expect(idsOn("linux")).toHaveLength(SHORTCUTS.length);
});

it("says what is missing or who keeps a refused chord, in the words of the platform", () => {
  const press = COMMAND_J;

  expect(refusalWords("modifier", { platform: "darwin", press })).toBe("Add ⌘");
  expect(refusalWords("modifier", { platform: "linux", press })).toBe(
    "Add Ctrl",
  );
  expect(refusalWords("system", { platform: "darwin", press })).toBe(
    "macOS keeps this one",
  );
  expect(refusalWords("system", { platform: "linux", press })).toBe(
    "The desktop keeps this one",
  );
  expect(refusalWords("menu", { platform: "darwin", press })).toBe(
    "Verdikt’s menu keeps this one",
  );
  expect(refusalWords("key", { platform: "darwin", press })).toBe(
    "This key cannot be used",
  );
  expect(refusalWords("terminal", { platform: "linux", press })).toMatch(
    /add Shift$/,
  );
  expect(
    refusalWords("terminal", {
      platform: "linux",
      press: { ...press, shift: true },
    }),
  ).not.toMatch(/Shift/);
});

describe("shortcutMatches", () => {
  it("finds a shortcut by its name", () => {
    expect(found("sideb")).toEqual(["toggle-sidebar"]);
    expect(found("")).toHaveLength(listedOn("darwin").length);
    expect(found("rockets")).toEqual([]);
  });

  it("finds a shortcut by its keys, as symbols or as words", () => {
    expect(found("⌘K")).toEqual(["command-menu"]);
    expect(found("cmd k")).toEqual(["command-menu"]);
    expect(found("Ctrl+Shift+K", "linux")).toEqual(["command-menu"]);
  });

  it("finds a run of digits by any digit it holds", () => {
    expect(found("⌘5")).toEqual(["go-to-task"]);
  });
});
