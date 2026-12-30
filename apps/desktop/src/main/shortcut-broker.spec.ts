import { EventEmitter } from "node:events";

import {
  keymapOf,
  SHORTCUT_MESSAGE,
  SHORTCUT_PRESS_MESSAGE,
  SHORTCUT_RECORDING_MESSAGE,
  TYPING_READY_MESSAGE,
} from "@repo/sdk/electron-bridge";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";

import type { ReplayedKey } from "./held-typing.js";
import { ShortcutBroker } from "./shortcut-broker.js";
import type { KeyInput } from "./shortcut-matcher.js";

const listen = vi.hoisted(() =>
  vi.fn<
    (channel: string, handler: (event: unknown, sent?: unknown) => void) => void
  >(),
);

vi.mock("electron", () => ({
  ipcMain: { on: listen },
}));

const ORIGIN = "verdikt-app://app";

const HOLD_TYPING_MS = 1000;

type FakeContents = EventEmitter & {
  mainFrame: { origin: string };
  send: Mock<(channel: string, fired: unknown) => void>;
  sendInputEvent: Mock<(event: ReplayedKey) => void>;
};

type Chord = Partial<KeyInput> & { key: string; code: string };

function fakeContents(): FakeContents {
  return Object.assign(new EventEmitter(), {
    mainFrame: { origin: ORIGIN },
    send: vi.fn<(channel: string, fired: unknown) => void>(),
    sendInputEvent: vi.fn<(event: ReplayedKey) => void>(),
  });
}

function keyInput(chord: Chord): KeyInput {
  return {
    type: "keyDown",
    meta: false,
    alt: false,
    shift: false,
    control: false,
    isAutoRepeat: false,
    isComposing: false,
    ...chord,
  };
}

const TOGGLE_SIDEBAR: Chord = { key: "b", code: "KeyB", meta: true };
const TOGGLE_RIGHT_PANEL: Chord = {
  key: "∫",
  code: "KeyB",
  meta: true,
  alt: true,
};
const COMMAND_MENU: Chord = { key: "k", code: "KeyK", meta: true };
const CLOSE_TAB: Chord = { key: "w", code: "KeyW", meta: true };
const FULL_PAGE: Chord = {
  key: "Enter",
  code: "Enter",
  meta: true,
  shift: true,
};

function press(contents: FakeContents, chord: Chord): boolean {
  const event = { preventDefault: vi.fn() };
  contents.emit("before-input-event", event, keyInput(chord));
  return event.preventDefault.mock.calls.length > 0;
}

function lastHold(contents: FakeContents): unknown {
  return contents.send.mock.calls
    .map(([, fired]): unknown => Reflect.get(Object(fired), "hold"))
    .findLast((hold) => hold !== undefined);
}

function typingReady(
  contents: FakeContents,
  {
    hold = lastHold(contents),
    frame = contents.mainFrame,
  }: { hold?: unknown; frame?: { origin: string } } = {},
): void {
  const handler = listen.mock.calls.find(
    ([channel]) => channel === TYPING_READY_MESSAGE,
  )?.[1];
  handler?.({ sender: contents, senderFrame: frame }, hold);
}

function record(
  contents: FakeContents,
  recording: unknown,
  frame: { origin: string } = contents.mainFrame,
): void {
  const handler = listen.mock.calls.find(
    ([channel]) => channel === SHORTCUT_RECORDING_MESSAGE,
  )?.[1];
  handler?.({ sender: contents, senderFrame: frame }, recording);
}

function typeText(contents: FakeContents, text: string): boolean[] {
  return [...text].flatMap((key) => [
    press(contents, { key, code: "" }),
    press(contents, { key, code: "", type: "keyUp" }),
  ]);
}

describe("ShortcutBroker", () => {
  let broker: ShortcutBroker;
  let warn: Mock<(message: string) => void>;

  beforeEach(() => {
    listen.mockReset();
    warn = vi.fn();
    broker = new ShortcutBroker({
      platform: "darwin",
      logger: { warn },
      isTrustedOrigin: (origin) => origin === ORIGIN,
    });
    broker.listen();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function attached(): FakeContents {
    const contents = fakeContents();
    broker.attach(contents);
    return contents;
  }

  it("holds back a shortcut that acts and sends it to the page once", () => {
    const contents = attached();

    expect(press(contents, TOGGLE_SIDEBAR)).toBe(true);
    expect(press(contents, TOGGLE_RIGHT_PANEL)).toBe(true);

    expect(contents.send.mock.calls).toEqual([
      [SHORTCUT_MESSAGE, { id: "toggle-sidebar", index: 0 }],
      [SHORTCUT_MESSAGE, { id: "toggle-right-panel", index: 0 }],
    ]);
  });

  it("swallows the repeats and the release of a key it held back, without sending them", () => {
    const contents = attached();
    press(contents, TOGGLE_SIDEBAR);

    expect(press(contents, { ...TOGGLE_SIDEBAR, isAutoRepeat: true })).toBe(
      true,
    );
    expect(press(contents, { ...TOGGLE_SIDEBAR, type: "keyUp" })).toBe(true);
    expect(press(contents, { ...TOGGLE_SIDEBAR, type: "keyUp" })).toBe(false);

    expect(contents.send).toHaveBeenCalledOnce();
  });

  it("lets through the release of a plain key after a held-back release that never came", () => {
    const contents = attached();
    press(contents, TOGGLE_SIDEBAR);

    expect(press(contents, { key: "b", code: "KeyB" })).toBe(false);
    expect(press(contents, { key: "b", code: "KeyB", type: "keyUp" })).toBe(
      false,
    );
  });

  it("forgets the keys it held back when the page navigates or its renderer goes", () => {
    const contents = attached();

    for (const gone of ["did-navigate", "render-process-gone", "destroyed"]) {
      press(contents, TOGGLE_SIDEBAR);
      contents.emit(gone);
      expect(press(contents, { ...TOGGLE_SIDEBAR, type: "keyUp" })).toBe(false);
    }
  });

  it("lets through a key that is no shortcut, and its release", () => {
    const contents = attached();

    expect(press(contents, { key: "b", code: "KeyB" })).toBe(false);
    expect(press(contents, { key: "b", code: "KeyB", type: "keyUp" })).toBe(
      false,
    );
    expect(contents.send).not.toHaveBeenCalled();
  });

  it("holds every shortcut of the main process, wherever the focus is, and sends it to the page", () => {
    const contents = attached();

    expect(press(contents, CLOSE_TAB)).toBe(true);
    expect(press(contents, FULL_PAGE)).toBe(true);
    expect(press(contents, { key: "n", code: "KeyN", meta: true })).toBe(true);
    expect(press(contents, COMMAND_MENU)).toBe(true);
    expect(contents.send.mock.calls).toEqual([
      [SHORTCUT_MESSAGE, { id: "close-tab", index: 0 }],
      [SHORTCUT_MESSAGE, { id: "show-file-full-page", index: 0 }],
      [SHORTCUT_MESSAGE, { id: "new-task", index: 0 }],
      [SHORTCUT_MESSAGE, { id: "command-menu", index: 0, hold: 1 }],
    ]);
  });

  it("sends Open in, ⌘ 1 to 9, Back and Forward to the page once a press", () => {
    const contents = attached();
    const chords: Chord[] = [
      { key: "o", code: "KeyO", meta: true },
      { key: "O", code: "KeyO", meta: true, shift: true },
      { key: "2", code: "Digit2", meta: true },
      { key: "[", code: "BracketLeft", meta: true },
      { key: "]", code: "BracketRight", meta: true },
    ];

    for (const chord of chords) {
      expect(press(contents, chord)).toBe(true);
      expect(press(contents, { ...chord, isAutoRepeat: true })).toBe(true);
      expect(press(contents, { ...chord, type: "keyUp" })).toBe(true);
    }

    expect(contents.send.mock.calls).toEqual([
      [SHORTCUT_MESSAGE, { id: "open-in-editor", index: 0 }],
      [SHORTCUT_MESSAGE, { id: "open-in-finder", index: 0 }],
      [SHORTCUT_MESSAGE, { id: "go-to-task", index: 1 }],
      [SHORTCUT_MESSAGE, { id: "back", index: 0 }],
      [SHORTCUT_MESSAGE, { id: "forward", index: 0 }],
    ]);
  });

  it("leaves Esc to the page, which acts on it itself", () => {
    const contents = attached();

    expect(press(contents, { key: "Escape", code: "Escape" })).toBe(false);
    expect(contents.send).not.toHaveBeenCalled();
  });

  it("lets through a key typed while an input method composes", () => {
    const contents = attached();

    expect(press(contents, { ...TOGGLE_SIDEBAR, isComposing: true })).toBe(
      false,
    );
    expect(contents.send).not.toHaveBeenCalled();
  });

  it("holds the keys typed after ⌘K until the page says its field is ready, then replays them in order", () => {
    const contents = attached();

    press(contents, COMMAND_MENU);
    expect(press(contents, { ...COMMAND_MENU, type: "keyUp" })).toBe(true);
    expect(typeText(contents, "pg")).toEqual([true, true, true, true]);
    expect(contents.sendInputEvent).not.toHaveBeenCalled();

    typingReady(contents);

    expect(contents.sendInputEvent.mock.calls.map(([event]) => event)).toEqual([
      { type: "keyDown", keyCode: "p", modifiers: [] },
      { type: "char", keyCode: "p", modifiers: [] },
      { type: "keyUp", keyCode: "p", modifiers: [] },
      { type: "keyDown", keyCode: "g", modifiers: [] },
      { type: "char", keyCode: "g", modifiers: [] },
      { type: "keyUp", keyCode: "g", modifiers: [] },
    ]);
    expect(typeText(contents, "s")).toEqual([false, false]);
  });

  it("lets the keys through at once after a shortcut that opens no field", () => {
    const contents = attached();

    press(contents, TOGGLE_SIDEBAR);

    expect(typeText(contents, "p")).toEqual([false, false]);
  });

  it("replays the held keys anyway when the page never says it is ready", () => {
    vi.useFakeTimers();
    const contents = attached();
    press(contents, COMMAND_MENU);
    typeText(contents, "p");

    vi.advanceTimersByTime(HOLD_TYPING_MS - 1);
    expect(contents.sendInputEvent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(contents.sendInputEvent).toHaveBeenCalledTimes(3);
    typingReady(contents);
    expect(contents.sendInputEvent).toHaveBeenCalledTimes(3);
  });

  it("holds the keys behind a shortcut pressed while it holds, so the page sees them in order", () => {
    const contents = attached();
    press(contents, COMMAND_MENU);

    expect(press(contents, TOGGLE_SIDEBAR)).toBe(true);
    typeText(contents, "p");

    expect(contents.send).toHaveBeenCalledOnce();
    typingReady(contents);
    expect(contents.sendInputEvent.mock.calls[0]?.[0]).toEqual({
      type: "keyDown",
      keyCode: "b",
      modifiers: ["meta"],
    });
  });

  it("refuses a ready from a subframe or an untrusted origin, and keeps holding", () => {
    const contents = attached();
    press(contents, COMMAND_MENU);
    typeText(contents, "p");

    typingReady(contents, { frame: { origin: ORIGIN } });
    typingReady(contents, { frame: { origin: "https://evil.example" } });

    expect(contents.sendInputEvent).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("drops the held keys when the page navigates or its renderer goes", () => {
    const contents = attached();

    for (const gone of ["did-navigate", "render-process-gone", "destroyed"]) {
      press(contents, COMMAND_MENU);
      typeText(contents, "p");
      contents.emit(gone);
      typingReady(contents);
      expect(typeText(contents, "p")).toEqual([false, false]);
    }
    expect(contents.sendInputEvent).not.toHaveBeenCalled();
  });

  it("keeps holding on a ready that names no hold, or one it never gave", () => {
    const contents = attached();
    press(contents, COMMAND_MENU);
    typeText(contents, "p");

    for (const hold of [null, "1", 2]) {
      typingReady(contents, { hold });
    }
    expect(contents.sendInputEvent).not.toHaveBeenCalled();

    typingReady(contents, { hold: 1 });
    expect(contents.sendInputEvent).toHaveBeenCalledTimes(3);
  });

  it("keeps holding for a menu opened again when the ready of the one before comes late", () => {
    const contents = attached();
    press(contents, COMMAND_MENU);
    const first = lastHold(contents);
    typingReady(contents, { hold: first });
    press(contents, { ...COMMAND_MENU, type: "keyUp" });
    press(contents, COMMAND_MENU);
    typeText(contents, "p");

    typingReady(contents, { hold: first });
    expect(contents.sendInputEvent).not.toHaveBeenCalled();

    typingReady(contents);
    expect(contents.sendInputEvent).toHaveBeenCalledTimes(3);
  });

  it("still lets the keys go after a second when only late readies come", () => {
    vi.useFakeTimers();
    const contents = attached();
    press(contents, COMMAND_MENU);
    vi.advanceTimersByTime(HOLD_TYPING_MS);
    const late = lastHold(contents);
    press(contents, { ...COMMAND_MENU, type: "keyUp" });
    press(contents, COMMAND_MENU);
    typeText(contents, "p");

    typingReady(contents, { hold: late });
    vi.advanceTimersByTime(HOLD_TYPING_MS - 1);
    expect(contents.sendInputEvent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(contents.sendInputEvent).toHaveBeenCalledTimes(3);
    expect(typeText(contents, "p")).toEqual([false, false]);
  });

  it.each(["did-navigate", "render-process-gone"])(
    "gives the page after %s a hold the page before cannot end",
    (gone) => {
      const contents = attached();
      press(contents, COMMAND_MENU);
      const before = lastHold(contents);
      contents.emit(gone);
      press(contents, COMMAND_MENU);
      typeText(contents, "p");

      typingReady(contents, { hold: before });
      expect(contents.sendInputEvent).not.toHaveBeenCalled();
      typingReady(contents);
      expect(contents.sendInputEvent).toHaveBeenCalledTimes(3);
    },
  );

  it("gives each window its own holds", () => {
    const contents = attached();
    const other = attached();
    press(contents, COMMAND_MENU);
    press(other, COMMAND_MENU);

    expect(lastHold(other)).not.toBe(lastHold(contents));
  });

  it("ignores a ready while it holds nothing", () => {
    const contents = attached();

    typingReady(contents);

    expect(contents.sendInputEvent).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("fires the chord the user gave a shortcut, and lets the one it had through", () => {
    const contents = attached();
    broker.follow(
      keymapOf("darwin", {
        darwin: {
          "toggle-sidebar": [
            {
              key: "j",
              code: "KeyJ",
              match: "key",
              meta: true,
              alt: false,
              shift: false,
              ctrl: false,
            },
          ],
          "command-menu": [],
        },
      }),
    );

    expect(press(contents, { key: "j", code: "KeyJ", meta: true })).toBe(true);
    expect(press(contents, TOGGLE_SIDEBAR)).toBe(false);
    expect(press(contents, COMMAND_MENU)).toBe(false);

    expect(contents.send.mock.calls).toEqual([
      [SHORTCUT_MESSAGE, { id: "toggle-sidebar", index: 0 }],
    ]);
  });

  describe("while the page records a shortcut", () => {
    const PRESS_K = {
      key: "k",
      code: "KeyK",
      meta: true,
      alt: false,
      shift: false,
      ctrl: false,
    };

    it("holds back every key and tells the page each press, its modifiers and repeats left out", () => {
      const contents = attached();
      record(contents, true);

      expect(press(contents, { key: "Meta", code: "MetaLeft" })).toBe(true);
      expect(press(contents, COMMAND_MENU)).toBe(true);
      expect(press(contents, { ...COMMAND_MENU, isAutoRepeat: true })).toBe(
        true,
      );
      expect(press(contents, { ...COMMAND_MENU, type: "keyUp" })).toBe(true);
      expect(press(contents, { key: "q", code: "KeyQ", meta: true })).toBe(
        true,
      );
      expect(typeText(contents, "a")).toEqual([true, true]);

      expect(contents.send.mock.calls).toEqual([
        [SHORTCUT_PRESS_MESSAGE, PRESS_K],
        [SHORTCUT_PRESS_MESSAGE, { ...PRESS_K, key: "q", code: "KeyQ" }],
        [
          SHORTCUT_PRESS_MESSAGE,
          { ...PRESS_K, key: "a", code: "", meta: false },
        ],
      ]);
    });

    it("keeps the repeats and the release of a recorded key once the page has what it wants", () => {
      const contents = attached();
      const escape = { key: "Escape", code: "Escape" };
      record(contents, true);
      press(contents, escape);
      record(contents, false);

      expect(press(contents, { ...escape, isAutoRepeat: true })).toBe(true);
      expect(press(contents, { ...escape, type: "keyUp" })).toBe(true);
      expect(press(contents, escape)).toBe(false);
      expect(press(contents, COMMAND_MENU)).toBe(true);
      expect(contents.send).toHaveBeenLastCalledWith(SHORTCUT_MESSAGE, {
        id: "command-menu",
        index: 0,
        hold: 1,
      });
    });

    it("lets Tab leave, in both directions, which ends the recording", () => {
      const contents = attached();
      for (const shift of [false, true]) {
        contents.send.mockClear();
        record(contents, true);

        expect(press(contents, { key: "Tab", code: "Tab", shift })).toBe(false);

        expect(contents.send.mock.calls).toEqual([
          [SHORTCUT_PRESS_MESSAGE, null],
        ]);
        expect(typeText(contents, "a")).toEqual([false, false]);
      }
    });

    it("records ⌃Tab as a chord", () => {
      const contents = attached();
      record(contents, true);

      expect(press(contents, { key: "Tab", code: "Tab", control: true })).toBe(
        true,
      );
      expect(contents.send).toHaveBeenCalledExactlyOnceWith(
        SHORTCUT_PRESS_MESSAGE,
        { ...PRESS_K, key: "Tab", code: "Tab", meta: false, ctrl: true },
      );
    });

    it("ends, and tells the page, when the window loses the focus", () => {
      const contents = attached();
      record(contents, true);

      contents.emit("blur");
      contents.emit("blur");

      expect(contents.send.mock.calls).toEqual([
        [SHORTCUT_PRESS_MESSAGE, null],
      ]);
      expect(typeText(contents, "a")).toEqual([false, false]);
    });

    it.each(["did-navigate", "render-process-gone", "destroyed"])(
      "ends on %s",
      (gone) => {
        const contents = attached();
        record(contents, true);

        contents.emit(gone);

        expect(typeText(contents, "a")).toEqual([false, false]);
      },
    );

    it("starts from the page alone, never from a subframe or another origin, and only in its window", () => {
      const contents = attached();
      const other = attached();

      record(contents, true, { origin: ORIGIN });
      record(contents, true, { origin: "https://evil.example" });
      record(contents, "yes");
      expect(typeText(contents, "a")).toEqual([false, false]);
      expect(warn).toHaveBeenCalledTimes(2);

      record(contents, true);
      expect(typeText(other, "a")).toEqual([false, false]);
      expect(typeText(contents, "a")).toEqual([true, true]);
    });
  });
});
