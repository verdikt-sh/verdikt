import { EventEmitter } from "node:events";

import { SHORTCUT_MESSAGE } from "@repo/sdk/electron-bridge";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { ShortcutBroker } from "./shortcut-broker.js";
import type { KeyInput } from "./shortcut-matcher.js";

type FakeContents = EventEmitter & {
  send: Mock<(channel: string, fired: unknown) => void>;
};

type Chord = Partial<KeyInput> & { key: string; code: string };

function fakeContents(): FakeContents {
  return Object.assign(new EventEmitter(), {
    send: vi.fn<(channel: string, fired: unknown) => void>(),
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

describe("ShortcutBroker", () => {
  let broker: ShortcutBroker;

  beforeEach(() => {
    broker = new ShortcutBroker({ platform: "darwin" });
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
    expect(press(contents, COMMAND_MENU)).toBe(true);
    expect(press(contents, { key: "n", code: "KeyN", meta: true })).toBe(true);
    expect(contents.send.mock.calls).toEqual([
      [SHORTCUT_MESSAGE, { id: "close-tab", index: 0 }],
      [SHORTCUT_MESSAGE, { id: "show-file-full-page", index: 0 }],
      [SHORTCUT_MESSAGE, { id: "command-menu", index: 0 }],
      [SHORTCUT_MESSAGE, { id: "new-task", index: 0 }],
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
});
