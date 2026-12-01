import { EventEmitter } from "node:events";

import {
  SHORTCUT_MESSAGE,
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
  vi.fn<(channel: string, handler: (event: unknown) => void) => void>(),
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

function typingReady(
  contents: FakeContents,
  frame: { origin: string } = contents.mainFrame,
): void {
  const handler = listen.mock.calls.find(
    ([channel]) => channel === TYPING_READY_MESSAGE,
  )?.[1];
  handler?.({ sender: contents, senderFrame: frame });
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
      [SHORTCUT_MESSAGE, { id: "command-menu", index: 0 }],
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

    typingReady(contents, { origin: ORIGIN });
    typingReady(contents, { origin: "https://evil.example" });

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

  it("ignores a ready while it holds nothing", () => {
    const contents = attached();

    typingReady(contents);

    expect(contents.sendInputEvent).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
