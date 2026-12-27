import {
  bindingsIn,
  chordOf,
  chordRefusal,
  type Keymap,
  type KeyPress,
  keymapOf,
  pressMatchesBinding,
  type ShortcutId,
  type ShortcutChanges,
  SHORTCUTS,
} from "@repo/sdk/electron-bridge";
import { describe, expect, it } from "vitest";

import {
  defaultsOf,
  isChanged,
  listedOn,
  ownersOf,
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
  changes: ShortcutChanges,
  change: WantedChords,
): ShortcutChanges {
  return withChords(changes, {
    keymap: keymapOf("darwin", changes),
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
    const changes = {
      linux: { find: [] },
      darwin: { "of-a-later-version": [] },
    };

    expect(given(changes, { id: "back", chords: [], press: null })).toEqual({
      linux: { find: [] },
      darwin: { "of-a-later-version": [], back: [] },
    });
  });

  it("leaves no two commands on a chord, whatever is recorded, cleared or reset", () => {
    let changes: ShortcutChanges = {};
    for (const { id } of SHORTCUTS.filter(({ editable }) => editable)) {
      changes = given(changes, wanted(id, COMMAND_J));
      changes = given(changes, defaultsOf(id, "darwin"));
      changes = given(changes, wanted(id, COMMAND_K));
      const chords = SHORTCUTS.flatMap((shortcut) =>
        bindingsIn(keymapOf("darwin", changes), shortcut.id).map((binding) =>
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

const CODES = [
  ..."QWERTYUIOPASDFGHJKLZXCVBNM".split("").map((letter) => `Key${letter}`),
  ..."1234567890".split("").map((digit) => `Digit${digit}`),
  "Minus",
  "Equal",
  "BracketLeft",
  "BracketRight",
  "Semicolon",
  "Quote",
  "Backslash",
  "Comma",
  "Period",
  "Slash",
  "Backquote",
];

const LAYOUTS: Readonly<Record<string, readonly [string, string]>> = {
  US: [
    "qwertyuiopasdfghjklzxcvbnm1234567890-=[];'\\,./`",
    'QWERTYUIOPASDFGHJKLZXCVBNM!@#$%^&*()_+{}:"|<>?~',
  ],
  "French AZERTY": [
    "azertyuiopqsdfghjklwxcvbn,&é\"'(§è!çà)-^$mù`;:=<",
    "AZERTYUIOPQSDFGHJKLWXCVBN?1234567890°_¨*M%£./+>",
  ],
  German: [
    "qwertzuiopasdfghjklyxcvbnm1234567890ß´ü+öä#,.-<",
    "QWERTZUIOPASDFGHJKLYXCVBNM!\"§$%&/()=?`Ü*ÖÄ';:_>",
  ],
  Spanish: [
    "qwertyuiopasdfghjklzxcvbnm1234567890'¡`+ñ´ç,.-<",
    'QWERTYUIOPASDFGHJKLZXCVBNM!"·$%&/()=?¿^*Ñ¨Ç;:_>',
  ],
  Italian: [
    "qwertyuiopasdfghjklzxcvbnm1234567890'ìè+òàù,.-<",
    'QWERTYUIOPASDFGHJKLZXCVBNM!"£$%&/()=?^é*ç°§;:_>',
  ],
  Swedish: [
    "qwertyuiopasdfghjklzxcvbnm1234567890+´å¨öä',.-<",
    'QWERTYUIOPASDFGHJKLZXCVBNM!"#€%&/()=?`Å^ÖÄ*;:_>',
  ],
  Russian: [
    "йцукенгшщзфывапролдячсмить1234567890-=хъжэ\\бю.]",
    'ЙЦУКЕНГШЩЗФЫВАПРОЛДЯЧСМИТЬ!"№%:,.;()_+ХЪЖЭ/БЮ,[',
  ],
  Dvorak: [
    "',.pyfgcrlaoeuidhtn;qjkxbm1234567890[]/=s-\\wvz`",
    '"<>PYFGCRLAOEUIDHTN:QJKXBM!@#$%^&*(){}?+S_|WVZ~',
  ],
};

const HELD: readonly Partial<KeyPress>[] = [
  {},
  { shift: true },
  { alt: true },
  { alt: true, shift: true },
  { ctrl: true, meta: true },
  { ctrl: true, meta: true, shift: true },
];

const GIVEN_TO = [
  "command-menu",
  "settings",
  "forward",
  "open-in-finder",
  "copy-path",
] as const;

function pressesOn(layout: string, platform: string) {
  const [plain, shifted] = LAYOUTS[layout] ?? ["", ""];
  const main = platform === "darwin" ? "meta" : "ctrl";
  return HELD.flatMap((held) =>
    CODES.map((code, index) => {
      const label = plain[index] ?? "";
      const typed = held.shift === true ? (shifted[index] ?? "") : label;
      const press: KeyPress = {
        code,
        key: platform === "darwin" && held.alt === true ? "Dead" : typed,
        meta: false,
        ctrl: false,
        alt: false,
        shift: false,
        [main]: true,
        ...held,
      };
      return { press, chords: [chordOf(press, label)] };
    }),
  );
}

function answersTo(press: KeyPress, keymap: Keymap): ShortcutId[] {
  return SHORTCUTS.filter(({ id }) =>
    bindingsIn(keymap, id).some((binding) =>
      pressMatchesBinding(press, binding),
    ),
  ).map(({ id }) => id);
}

describe.each(["darwin", "linux"])(
  "a chord the page accepts on %s",
  (platform) => {
    it.each(Object.keys(LAYOUTS))(
      "is in the keymap and fires its command alone, on the %s layout",
      (layout) => {
        const keymap = keymapOf(platform, {});
        const accepted = pressesOn(layout, platform)
          .filter(({ press }) => chordRefusal(press, platform) === null)
          .flatMap((recorded) => GIVEN_TO.map((id) => ({ id, ...recorded })))
          .filter((change) =>
            ownersOf({ keymap, wanted: change }).every(
              ({ editable }) => editable,
            ),
          );
        const lost = accepted.flatMap((change) => {
          const { id, press } = change;
          const changes = withChords({}, { keymap, wanted: change });
          const answers = answersTo(press, keymapOf(platform, changes));
          return answers.join(",") === id ? [] : [{ id, press, answers }];
        });

        expect(lost).toEqual([]);
        expect(accepted.length).toBeGreaterThan(300);
      },
    );
  },
);

describe("ownersOf", () => {
  it("names the command that has the chord, never the one that asks for it", () => {
    const keymap = keymapOf("darwin", {});

    expect(ownersOf({ keymap, wanted: wanted("find", COMMAND_K) })).toEqual([
      expect.objectContaining({ id: "command-menu" }),
    ]);
    expect(
      ownersOf({ keymap, wanted: wanted("command-menu", COMMAND_K) }),
    ).toEqual([]);
    expect(ownersOf({ keymap, wanted: wanted("find", COMMAND_J) })).toEqual([]);
  });

  it("finds a command that answers the same key on this layout, though its chord sits elsewhere", () => {
    expect(
      ownersOf({
        keymap: keymapOf("darwin", {}),
        wanted: wanted("find", command("/", "BracketLeft")),
      }),
    ).toEqual([expect.objectContaining({ id: "back" })]);
  });

  it("finds everyone who took a default chord before it is given back", () => {
    const once = given({}, wanted("find", command("t", "KeyT")));
    const twice = given(once, wanted("back", command("p", "KeyP")));
    const keymap = keymapOf("darwin", twice);

    expect(
      ownersOf({ keymap, wanted: defaultsOf("open-file", "darwin") }),
    ).toEqual([
      expect.objectContaining({ id: "find" }),
      expect.objectContaining({ id: "back" }),
    ]);
  });
});

it("puts every shortcut of this platform back, and only those", () => {
  const changes = { darwin: { find: [] }, linux: { find: [] } };

  expect(isChanged("find", { platform: "darwin", changes })).toBe(true);
  expect(isChanged("back", { platform: "darwin", changes })).toBe(false);
  expect(withDefaults(changes, "darwin")).toEqual({ linux: { find: [] } });
});

it("lists the terminal's copy and paste on Linux alone", () => {
  expect(idsOn("darwin")).not.toContain("copy-in-terminal");
  expect(idsOn("linux")).toHaveLength(SHORTCUTS.length);
});

it("says what is missing or who keeps a refused chord, in the words of the platform", () => {
  const press = COMMAND_J;

  expect(refusalWords("modifier", { platform: "darwin", press })).toBe(
    "Add ⌘ or ⌃",
  );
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
    expect(found("+")).toEqual([]);
  });

  it("finds a shortcut by its keys, as symbols or as words", () => {
    expect(found("⌘K")).toEqual(["command-menu"]);
    expect(found("cmd k")).toEqual(["command-menu"]);
    expect(found("Ctrl+Shift+K", "linux")).toEqual(["command-menu"]);
  });

  it("finds a shortcut by its modifiers in any order", () => {
    for (const query of ["⇧⌘C", "⌘⇧C", "cmd shift c", "Shift+Cmd+C"]) {
      expect(found(query)).toEqual(["copy-contents"]);
    }
    expect(found("shift ctrl k", "linux")).toEqual(["command-menu"]);
    expect(found("⌘⌥")).toContain("copy-path");
    expect(found("⌘⌥")).toEqual(found("⌥⌘"));
  });

  it("finds a run of digits by any digit it holds", () => {
    expect(found("⌘5")).toEqual(["go-to-task"]);
  });
});
