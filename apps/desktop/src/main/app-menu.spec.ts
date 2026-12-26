import type { Logger } from "@repo/logging/logger";
import { keymapOf, type ShortcutChord } from "@repo/sdk/electron-bridge";
import type { MenuItemConstructorOptions } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppMenu, closeWindowAccelerator, type MenuAsk } from "./app-menu.js";

const setApplicationMenu = vi.hoisted(() =>
  vi.fn<(items: MenuItemConstructorOptions[]) => void>(),
);

vi.mock("electron", () => ({
  app: { isPackaged: true, getPath: () => "/tmp/logs" },
  Menu: {
    buildFromTemplate: (items: MenuItemConstructorOptions[]) => items,
    setApplicationMenu,
  },
  shell: { openPath: () => Promise.resolve(""), openExternal: vi.fn() },
}));

const logger = { warn: vi.fn() } as unknown as Logger;

const onProblemReport = vi.fn<(ask: MenuAsk) => void>();

const COMMAND_J: ShortcutChord = {
  key: "j",
  code: "KeyJ",
  match: "key",
  meta: true,
  alt: false,
  shift: false,
  ctrl: false,
};

const COMMAND_W: ShortcutChord = { ...COMMAND_J, key: "w", code: "KeyW" };

const DEFAULTS = keymapOf("darwin", {});

const CLOSE_TAB_MOVED = keymapOf("darwin", {
  darwin: { "close-tab": [COMMAND_J] },
});

const CLOSE_TAB_CLEARED = keymapOf("darwin", { darwin: { "close-tab": [] } });

function appMenu(platform: NodeJS.Platform): AppMenu {
  return new AppMenu({ platform, logger, onAsk: onProblemReport });
}

function shownMenu(): MenuItemConstructorOptions[] {
  return setApplicationMenu.mock.calls.at(-1)?.[0] ?? [];
}

function menuItems(
  platform: NodeJS.Platform = process.platform,
): MenuItemConstructorOptions[] {
  appMenu(platform).install();
  return shownMenu();
}

function submenuOf(label: string): unknown {
  return shownMenu().find((item) => item.label === label)?.submenu;
}

beforeEach(() => {
  setApplicationMenu.mockReset();
});

describe("closeWindowAccelerator", () => {
  it("moves Close Window to ⇧⌘W while ⌘W closes the tab", () => {
    expect(closeWindowAccelerator(DEFAULTS)).toBe("Shift+Command+W");
  });

  it("gives Close Window its ⌘W back once the user moves or clears Close the tab", () => {
    expect(closeWindowAccelerator(CLOSE_TAB_MOVED)).toBeNull();
    expect(closeWindowAccelerator(CLOSE_TAB_CLEARED)).toBeNull();
  });

  it("moves it as well when the user gives ⌘W to another command", () => {
    expect(
      closeWindowAccelerator(
        keymapOf("darwin", {
          darwin: { "close-tab": [], "new-task": [COMMAND_W] },
        }),
      ),
    ).toBe("Shift+Command+W");
  });

  it("keeps it on Ctrl+Shift+Q on Linux whatever the user changes, so that Ctrl+W, which closes a tab elsewhere, never quits the app", () => {
    expect(closeWindowAccelerator(keymapOf("linux", {}))).toBe("Ctrl+Shift+Q");
    expect(
      closeWindowAccelerator(keymapOf("linux", { linux: { "close-tab": [] } })),
    ).toBe("Ctrl+Shift+Q");
  });
});

describe("AppMenu", () => {
  it("follows the user's shortcuts, and is rebuilt only when an accelerator moves", () => {
    const menu = appMenu("darwin");
    menu.install();
    expect(submenuOf("File")).toEqual([
      { role: "close", accelerator: "Shift+Command+W" },
    ]);

    menu.follow(
      keymapOf("darwin", { darwin: { "command-menu": [COMMAND_J] } }),
    );
    expect(setApplicationMenu).toHaveBeenCalledOnce();

    menu.follow(CLOSE_TAB_MOVED);
    expect(setApplicationMenu).toHaveBeenCalledTimes(2);
    expect(submenuOf("File")).toEqual([{ role: "close" }]);
  });

  it("opens with the user's shortcuts when they come before the menu", () => {
    const menu = appMenu("darwin");

    menu.follow(CLOSE_TAB_CLEARED);
    expect(setApplicationMenu).not.toHaveBeenCalled();
    menu.install();

    expect(submenuOf("File")).toEqual([{ role: "close" }]);
  });

  it("asks for an update check from the app menu on macOS", () => {
    const [first] = menuItems("darwin");
    const entries = (first?.submenu ?? []) as MenuItemConstructorOptions[];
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
    const file = menuItems("darwin").find((item) => item.label === "File");

    expect(file?.submenu).toEqual([
      { role: "close", accelerator: "Shift+Command+W" },
    ]);
  });

  it("keeps the standard File menu elsewhere", () => {
    expect(menuItems("linux")).toContainEqual({ role: "fileMenu" });
    expect(shownMenu().some((item) => item.label === "File")).toBe(false);
  });

  it("writes the Window menu on Linux, with Close Window on Ctrl+Shift+Q", () => {
    const window = menuItems("linux").find((item) => item.label === "Window");

    expect(window?.submenu).toEqual([
      { role: "minimize" },
      { role: "close", accelerator: "Ctrl+Shift+Q", label: "Close Window" },
    ]);
  });
});
