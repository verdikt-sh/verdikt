import { beforeEach, expect, it, vi } from "vitest";

import { createMainWindow } from "./main-window.js";

const electron = vi.hoisted(() => {
  const built: unknown[] = [];
  const painted: string[] = [];
  class BrowserWindow {
    public once = vi.fn();
    public setBackgroundColor = (colour: string) => painted.push(colour);
    public loadURL = () => Promise.resolve();
    public isDestroyed = () => true;
    public constructor(options: unknown) {
      built.push(options);
    }
  }
  return { built, painted, BrowserWindow };
});

vi.mock("electron", () => electron);

const theme = {
  background: () => "#ffffff",
  onBackground: () => () => undefined,
};

beforeEach(() => {
  electron.built.length = 0;
});

it("lets the click that activates the window reach the page", () => {
  createMainWindow({
    preload: "",
    url: "",
    inactive: false,
    theme,
    onShown: () => undefined,
  });

  expect(electron.built).toEqual([
    expect.objectContaining({ acceptFirstMouse: true }),
  ]);
});

it("opens on the background of the theme, and repaints it when the theme changes", () => {
  let background = "#2e3440";
  const changed: (() => void)[] = [];
  createMainWindow({
    preload: "",
    url: "",
    inactive: false,
    theme: {
      background: () => background,
      onBackground: (listener) => {
        changed.push(listener);
        return () => undefined;
      },
    },
    onShown: () => undefined,
  });

  expect(electron.built).toEqual([
    expect.objectContaining({ backgroundColor: "#2e3440" }),
  ]);
  background = "#faf7f1";
  for (const listener of changed) listener();
  expect(electron.painted).toEqual(["#faf7f1"]);
});
