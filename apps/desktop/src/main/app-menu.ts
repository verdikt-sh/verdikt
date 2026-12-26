import type { Logger } from "@repo/logging/logger";
import {
  type Keymap,
  keymapOf,
  type ProblemReportAsk,
  shortcutPressed,
} from "@repo/sdk/electron-bridge";
import { app, Menu, type MenuItemConstructorOptions, shell } from "electron";

import { openExternally } from "./security.js";

const HOMEPAGE = "https://github.com/verdikt-sh/verdikt";

const COMMAND_W = {
  key: "w",
  code: "KeyW",
  meta: true,
  alt: false,
  shift: false,
  ctrl: false,
};

export function closeWindowAccelerator(keymap: Keymap): string | null {
  if (keymap.platform === "darwin") {
    return shortcutPressed(COMMAND_W, keymap) === null
      ? null
      : "Shift+Command+W";
  }
  return keymap.platform === "linux" ? "Ctrl+Shift+Q" : null;
}

function closeItem(keymap: Keymap): MenuItemConstructorOptions {
  const accelerator = closeWindowAccelerator(keymap);
  return accelerator === null
    ? { role: "close" }
    : { role: "close", accelerator };
}

function fileMenu(keymap: Keymap): MenuItemConstructorOptions {
  if (keymap.platform !== "darwin") return { role: "fileMenu" };
  return { label: "File", submenu: [closeItem(keymap)] };
}

function windowMenu(keymap: Keymap): MenuItemConstructorOptions {
  if (keymap.platform === "darwin") return { role: "windowMenu" };
  return {
    label: "Window",
    submenu: [
      { role: "minimize" },
      { ...closeItem(keymap), label: "Close Window" },
    ],
  };
}

export type MenuAsk = ProblemReportAsk | "check-for-updates";

function macAppMenu(onAsk: (ask: MenuAsk) => void): MenuItemConstructorOptions {
  return {
    role: "appMenu",
    submenu: [
      { role: "about" },
      {
        label: "Check for Updates…",
        click: () => {
          onAsk("check-for-updates");
        },
      },
      { type: "separator" },
      { role: "services" },
      { type: "separator" },
      { role: "hide" },
      { role: "hideOthers" },
      { role: "unhide" },
      { type: "separator" },
      { role: "quit" },
    ],
  };
}

export type AppMenuOptions = {
  platform: NodeJS.Platform;
  logger: Logger;
  onAsk: (ask: MenuAsk) => void;
};

export class AppMenu {
  private keymap: Keymap;
  private installed = false;

  public constructor(private readonly options: AppMenuOptions) {
    this.keymap = keymapOf(options.platform, {});
  }

  public install(): void {
    this.installed = true;
    Menu.setApplicationMenu(buildAppMenu(this.keymap, this.options));
  }

  public follow(keymap: Keymap): void {
    const before = closeWindowAccelerator(this.keymap);
    this.keymap = keymap;
    if (this.installed && closeWindowAccelerator(keymap) !== before) {
      this.install();
    }
  }
}

function buildAppMenu(
  keymap: Keymap,
  { logger, onAsk }: Pick<AppMenuOptions, "logger" | "onAsk">,
): Menu {
  const isMac = keymap.platform === "darwin";
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [macAppMenu(onAsk)] : []),
    fileMenu(keymap),
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" as const }]),
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    windowMenu(keymap),
    {
      role: "help",
      submenu: [
        {
          label: "Verdikt on GitHub",
          click: () => {
            openExternally(HOMEPAGE, logger);
          },
        },
        {
          label: "Show Logs",
          click: () => {
            void showLogs(logger);
          },
        },
        { type: "separator" },
        {
          label: "Report a problem…",
          click: () => {
            onAsk("report");
          },
        },
        {
          label: "Copy diagnostics",
          click: () => {
            onAsk("copy-diagnostics");
          },
        },
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
}

async function showLogs(logger: Logger): Promise<void> {
  const directory = app.getPath("logs");
  const failure = await shell.openPath(directory);
  if (failure !== "") {
    logger.warn("failed to open the logs directory", { directory, failure });
  }
}
