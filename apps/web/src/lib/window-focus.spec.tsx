import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { stopMotionWhileUnfocused } from "~/lib/window-focus";

let stop = (): void => undefined;

function motionStopped(): boolean {
  return document.documentElement.hasAttribute("data-window-unfocused");
}

function fire(target: EventTarget, type: string): void {
  target.dispatchEvent(new Event(type));
}

function focusFrame(): void {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  frame.focus();
  expect(frame).toHaveFocus();
}

beforeEach(() => {
  stop = stopMotionWhileUnfocused();
  fire(window, "focus");
});

afterEach(() => {
  stop();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  document.documentElement.removeAttribute("data-window-unfocused");
});

it("stops the endless motion when the window loses the focus, and lets it go on when it is back", () => {
  expect(motionStopped()).toBe(false);

  fire(window, "blur");
  expect(motionStopped()).toBe(true);

  fire(window, "focus");
  expect(motionStopped()).toBe(false);
});

it("stops the motion while the page is hidden, and until the window has the focus again", () => {
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("hidden");
  fire(document, "visibilitychange");
  expect(motionStopped()).toBe(true);

  fire(window, "blur");
  visibility.mockReturnValue("visible");
  fire(document, "visibilitychange");
  expect(motionStopped()).toBe(true);

  fire(window, "focus");
  expect(motionStopped()).toBe(false);
});

it("lets the motion go on when the focus moves into a document's frame, and stops it when the window then loses the focus", () => {
  const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  focusFrame();
  fire(window, "blur");
  expect(motionStopped()).toBe(false);

  hasFocus.mockReturnValue(false);
  fire(window, "blur");
  expect(motionStopped()).toBe(true);

  hasFocus.mockReturnValue(true);
  fire(window, "focus");
  fire(window, "blur");
  expect(motionStopped()).toBe(false);
});

it("starts stopped in a window that opened behind another one", async () => {
  vi.resetModules();
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const fresh = await import("~/lib/window-focus");

  const stopFresh = fresh.stopMotionWhileUnfocused();
  const stopped = motionStopped();
  stopFresh();

  expect(stopped).toBe(true);
});
