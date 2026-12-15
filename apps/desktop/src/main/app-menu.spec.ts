import type { Logger } from "@repo/logging/logger";
import { type Shortcut, SHORTCUTS } from "@repo/sdk/electron-bridge";
import type { MenuItemConstructorOptions } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildAppMenu,
  closeWindowAccelerator,
  type MenuAsk,
} from "./app-menu.js";

vi.mock("electron", () => ({
  app: { isPackaged: true, getPath: () => "/tmp/logs" },
  Menu: {
    buildFromTemplate: (items: MenuItemConstructorOptions[]) => items,
  },
  shell: { openPath: () => Promise.resolve(""), openExternal: vi.fn() },
}));

const logger = { warn: vi.fn() } as unknown as Logger;

const onProblemReport = vi.fn<(ask: MenuAsk) => void>();

const CLOSE_TAB = SHORTCUTS.find((entry) => entry.id === "close-tab");

const platform = process.platform;

function onPlatform(name: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value: name });
}

function menuItems(): MenuItemConstructorOptions[] {
  return buildAppMenu(
    logger,
    onProblemReport,
  ) as unknown as MenuItemConstructorOptions[];
}

function closeTab(entry: Partial<Shortcut>): Shortcut {
  return { ...(CLOSE_TAB as Shortcut), ...entry };
}

afterEach(() => {
  onPlatform(platform);
});

describe("closeWindowAccelerator", () => {
  it("moves Close Window to ⇧⌘W when a shortcut that acts replaces it", () => {
    expect(closeWindowAccelerator([closeTab({ acts: true })], "darwin")).toBe(
      "Shift+Command+W",
    );
  });

  it("keeps the role's own accelerator while the shortcut does not act", () => {
    expect(closeWindowAccelerator([closeTab({ acts: false })])).toBeNull();
  });

  it("keeps it when no shortcut replaces the role", () => {
    expect(
      closeWindowAccelerator([closeTab({ replacesMenuRole: null })]),
    ).toBeNull();
    expect(closeWindowAccelerator([])).toBeNull();
  });

  it("moves it for the registry, where ⌘W closes the tab", () => {
    expect(closeWindowAccelerator(SHORTCUTS, "darwin")).toBe("Shift+Command+W");
  });

  it("moves it to Ctrl+Shift+Q on Linux, so that Ctrl+W, which closes a tab elsewhere, never quits the app", () => {
    expect(closeWindowAccelerator(SHORTCUTS, "linux")).toBe("Ctrl+Shift+Q");
  });
});

describe("buildAppMenu", () => {
  it("asks for an update check from the app menu on macOS", () => {
    onPlatform("darwin");
    const [appMenu] = menuItems();
    const entries = (appMenu?.submenu ?? []) as MenuItemConstructorOptions[];
    const check = entries.find((item) => item.label === "Check for Updates…");

    const click = check?.click as (() => void) | undefined;
    click?.();

    expect(onProblemReport).toHaveBeenCalledExactlyOnceWith(
      "check-for-updates",
    );
  });

  it.each([
    ["Report a problem…", "report"],
    ["Copy diagnostics", "copy-diagnostics"],
  ])("hands %j of the Help menu to the page", (label, ask) => {
    const help = menuItems().find((item) => item.role === "help");
    const entries = (help?.submenu ?? []) as MenuItemConstructorOptions[];
    const entry = entries.find((item) => item.label === label);

    const click = entry?.click as (() => void) | undefined;
    click?.();

    expect(onProblemReport).toHaveBeenCalledExactlyOnceWith(ask);
  });

  it("writes the File menu on macOS, with Close Window on ⇧⌘W", () => {
    onPlatform("darwin");

    const file = menuItems().find((item) => item.label === "File");

    expect(file?.submenu).toEqual([
      { role: "close", accelerator: "Shift+Command+W" },
    ]);
  });

  it("keeps the standard File menu elsewhere", () => {
    onPlatform("linux");

    expect(menuItems()).toContainEqual({ role: "fileMenu" });
    expect(menuItems().some((item) => item.label === "File")).toBe(false);
  });

  it("writes the Window menu on Linux, with Close Window on Ctrl+Shift+Q", () => {
    onPlatform("linux");

    const window = menuItems().find((item) => item.label === "Window");

    expect(window?.submenu).toEqual([
      { role: "minimize" },
      { role: "close", accelerator: "Ctrl+Shift+Q", label: "Close Window" },
    ]);
  });
});
