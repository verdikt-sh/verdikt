import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createXterm } from "~/features/terminal/lib/xterm-factory";
import type { Xterm } from "~/features/terminal/lib/xterm-factory";
import { keyHandler } from "~/features/terminal/lib/xterm-keys";

const opened: Xterm[] = [];
const NO_SELECTION = { copy: () => undefined };

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      public observe(): void {}
      public disconnect(): void {}
    },
  );
});

afterEach(() => {
  for (const xterm of opened.splice(0)) xterm.dispose();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function openTerminal(): { input: ReturnType<typeof vi.fn>; box: HTMLElement } {
  const input = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  opened.push(
    createXterm(container, {
      resize: vi.fn(async () => undefined),
      onResizeResult: vi.fn(),
      input,
      onLinkHover: vi.fn(),
      onPasteUnsafe: vi.fn(),
      pathLinks: () => null,
      platform: "darwin",
    }),
  );
  return {
    input,
    box: screen.getByRole("textbox", { name: "Terminal input" }),
  };
}

function press(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent("keydown", { cancelable: true, ...init });
}

it.each([
  { name: "Tab", shiftKey: false, sent: "\t" },
  { name: "Shift+Tab", shiftKey: true, sent: "\u001B[Z" },
])(
  "sends $name to the program alone, the focus staying in the terminal",
  ({ shiftKey, sent }) => {
    const { input, box } = openTerminal();

    const left = fireEvent.keyDown(box, { key: "Tab", keyCode: 9, shiftKey });

    expect(input).toHaveBeenCalledExactlyOnceWith(sent);
    expect(left).toBe(false);
  },
);

it("sends ⌘↵ to the program as a return", () => {
  const { input, box } = openTerminal();

  fireEvent.keyDown(box, {
    key: "Enter",
    code: "Enter",
    keyCode: 13,
    metaKey: true,
  });

  expect(input).toHaveBeenCalledExactlyOnceWith("\r");
});

it("never sends ⇧⌘↵, which shows the file full page, to the program", () => {
  const { input, box } = openTerminal();

  fireEvent.keyDown(box, {
    key: "Enter",
    code: "Enter",
    keyCode: 13,
    metaKey: true,
    shiftKey: true,
  });

  expect(input).not.toHaveBeenCalled();
});

it.each([
  { name: "⌘K", key: "k", code: "KeyK" },
  { name: "⌘N", key: "n", code: "KeyN" },
  { name: "⌘B", key: "b", code: "KeyB" },
  { name: "⌥⌘B", key: "∫", code: "KeyB", altKey: true },
  { name: "⌘O", key: "o", code: "KeyO" },
  { name: "⇧⌘O", key: "O", code: "KeyO", shiftKey: true },
  { name: "⌘,", key: ",", code: "Comma" },
  { name: "⌘1", key: "1", code: "Digit1" },
  { name: "⌘[", key: "[", code: "BracketLeft" },
  { name: "⌘]", key: "]", code: "BracketRight" },
  { name: "⌘F", key: "f", code: "KeyF" },
  { name: "⌘W", key: "w", code: "KeyW" },
  { name: "⇧⌘↵", key: "Enter", code: "Enter", shiftKey: true },
])("keeps $name, which the app takes, away from the terminal", (chord) => {
  expect(
    keyHandler("darwin", NO_SELECTION)(press({ metaKey: true, ...chord })),
  ).toBe(false);
});

it.each([
  { name: "⌘↵", key: "Enter", code: "Enter" },
  { name: "⌘C", key: "c", code: "KeyC" },
])("leaves $name to the terminal", (chord) => {
  expect(
    keyHandler("darwin", NO_SELECTION)(press({ metaKey: true, ...chord })),
  ).toBe(true);
});

it("leaves every key to the terminal outside the desktop app", () => {
  expect(
    keyHandler(
      null,
      NO_SELECTION,
    )(press({ key: "k", code: "KeyK", metaKey: true })),
  ).toBe(true);
});

it("cancels a Tab key down only", () => {
  const down = press({ key: "Tab", code: "Tab" });
  const up = new KeyboardEvent("keyup", {
    key: "Tab",
    code: "Tab",
    cancelable: true,
  });

  expect(keyHandler("darwin", NO_SELECTION)(down)).toBe(true);
  expect(keyHandler("darwin", NO_SELECTION)(up)).toBe(true);
  expect(down.defaultPrevented).toBe(true);
  expect(up.defaultPrevented).toBe(false);
});

it.each([
  { name: "Ctrl+Shift+K", key: "K", code: "KeyK", shiftKey: true },
  { name: "Ctrl+Shift+N", key: "N", code: "KeyN", shiftKey: true },
  { name: "Ctrl+Shift+B", key: "B", code: "KeyB", shiftKey: true },
  { name: "Ctrl+Alt+B", key: "b", code: "KeyB", altKey: true },
  { name: "Ctrl+Shift+O", key: "O", code: "KeyO", shiftKey: true },
  { name: "Ctrl+Alt+O", key: "o", code: "KeyO", altKey: true },
  { name: "Ctrl+,", key: ",", code: "Comma" },
  { name: "Ctrl+1", key: "1", code: "Digit1" },
  { name: "Ctrl+Shift+[", key: "{", code: "BracketLeft", shiftKey: true },
  { name: "Ctrl+Shift+F", key: "F", code: "KeyF", shiftKey: true },
  { name: "Ctrl+Shift+W", key: "W", code: "KeyW", shiftKey: true },
])(
  "keeps $name, which the app takes on Linux, away from the terminal",
  (chord) => {
    expect(
      keyHandler("linux", NO_SELECTION)(press({ ctrlKey: true, ...chord })),
    ).toBe(false);
  },
);

it.each([
  { name: "Ctrl+C", key: "c", code: "KeyC" },
  { name: "Ctrl+K", key: "k", code: "KeyK" },
  { name: "Ctrl+W", key: "w", code: "KeyW" },
  { name: "Ctrl+[", key: "[", code: "BracketLeft" },
  { name: "Ctrl+R", key: "r", code: "KeyR" },
  { name: "Ctrl+Shift+V", key: "V", code: "KeyV", shiftKey: true },
])("leaves $name to the terminal on Linux", (chord) => {
  expect(
    keyHandler("linux", NO_SELECTION)(press({ ctrlKey: true, ...chord })),
  ).toBe(true);
});

it("copies the selection on Ctrl+Shift+C on Linux, and sends nothing to the program", () => {
  const copy = vi.fn();
  const down = press({ key: "C", code: "KeyC", ctrlKey: true, shiftKey: true });

  expect(keyHandler("linux", { copy })(down)).toBe(false);
  expect(copy).toHaveBeenCalledOnce();
  expect(down.defaultPrevented).toBe(true);
});

it("leaves ⌘C to the menu's copy on macOS", () => {
  const copy = vi.fn();

  expect(
    keyHandler("darwin", { copy })(
      press({ key: "c", code: "KeyC", metaKey: true }),
    ),
  ).toBe(true);
  expect(copy).not.toHaveBeenCalled();
});
