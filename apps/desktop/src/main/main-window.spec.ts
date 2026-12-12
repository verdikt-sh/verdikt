import { expect, it, vi } from "vitest";

import { createMainWindow } from "./main-window.js";

const electron = vi.hoisted(() => {
  const built: unknown[] = [];
  class BrowserWindow {
    public once = vi.fn();
    public loadURL = () => Promise.resolve();
    public isDestroyed = () => true;
    public constructor(options: unknown) {
      built.push(options);
    }
  }
  const nativeTheme = { shouldUseDarkColors: false, on: vi.fn() };
  return { built, BrowserWindow, nativeTheme };
});

vi.mock("electron", () => electron);

it("lets the click that activates the window reach the page", () => {
  createMainWindow({
    preload: "",
    url: "",
    inactive: false,
    onShown: () => undefined,
  });

  expect(electron.built).toEqual([
    expect.objectContaining({ acceptFirstMouse: true }),
  ]);
});
