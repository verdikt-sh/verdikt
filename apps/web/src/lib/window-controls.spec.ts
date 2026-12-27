import { expect, it } from "vitest";

import { headerInset, WINDOW_CONTROLS_WIDTH } from "~/lib/window-controls";

it("keeps the room of the window controls on macOS", () => {
  expect(headerInset({ platform: "darwin", fullScreen: false })).toBe(
    WINDOW_CONTROLS_WIDTH,
  );
});

it("keeps none in full screen, where macOS hides the controls", () => {
  expect(headerInset({ platform: "darwin", fullScreen: true })).toBe(0);
});

it("keeps none outside macOS, or outside the desktop app", () => {
  expect(headerInset({ platform: "linux", fullScreen: false })).toBe(0);
  expect(headerInset({ platform: "win32", fullScreen: false })).toBe(0);
  expect(headerInset({ platform: null, fullScreen: false })).toBe(0);
});
