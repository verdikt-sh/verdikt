import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createXterm } from "~/features/terminal/lib/xterm-factory";
import type { Xterm } from "~/features/terminal/lib/xterm-factory";
import { keyHandler } from "~/features/terminal/lib/xterm-keys";

const opened: Xterm[] = [];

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
  expect(keyHandler("darwin")(press({ metaKey: true, ...chord }))).toBe(false);
});

it.each([
  { name: "⌘↵", key: "Enter", code: "Enter" },
  { name: "⌘C", key: "c", code: "KeyC" },
])("leaves $name to the terminal", (chord) => {
  expect(keyHandler("darwin")(press({ metaKey: true, ...chord }))).toBe(true);
});

it("leaves every key to the terminal outside the desktop app", () => {
  expect(
    keyHandler(null)(press({ key: "k", code: "KeyK", metaKey: true })),
  ).toBe(true);
});

it("cancels a Tab key down only", () => {
  const down = press({ key: "Tab", code: "Tab" });
  const up = new KeyboardEvent("keyup", {
    key: "Tab",
    code: "Tab",
    cancelable: true,
  });

  expect(keyHandler("darwin")(down)).toBe(true);
  expect(keyHandler("darwin")(up)).toBe(true);
  expect(down.defaultPrevented).toBe(true);
  expect(up.defaultPrevented).toBe(false);
});
