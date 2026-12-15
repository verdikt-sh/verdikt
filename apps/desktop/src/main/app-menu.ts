import type { Logger } from "@repo/logging/logger";
import {
  type ProblemReportAsk,
  type Shortcut,
  SHORTCUTS,
} from "@repo/sdk/electron-bridge";
import { app, Menu, type MenuItemConstructorOptions, shell } from "electron";

import { openExternally } from "./security.js";

const HOMEPAGE = "https://github.com/verdikt-sh/verdikt";

const MOVED_CLOSE_WINDOW: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "Shift+Command+W",
  linux: "Ctrl+Shift+Q",
};

export function closeWindowAccelerator(
  shortcuts: readonly Shortcut[],
  platform: NodeJS.Platform = process.platform,
): string | null {
  const replaced = shortcuts.some(
    (shortcut) => shortcut.acts && shortcut.replacesMenuRole === "close",
  );
  return replaced ? (MOVED_CLOSE_WINDOW[platform] ?? null) : null;
}

function closeItem(): MenuItemConstructorOptions {
  const accelerator = closeWindowAccelerator(SHORTCUTS);
  return accelerator === null
    ? { role: "close" }
    : { role: "close", accelerator };
}

function fileMenu(isMac: boolean): MenuItemConstructorOptions {
  if (!isMac) return { role: "fileMenu" };
  return { label: "File", submenu: [closeItem()] };
}

function windowMenu(isMac: boolean): MenuItemConstructorOptions {
  if (isMac) return { role: "windowMenu" };
  return {
    label: "Window",
    submenu: [{ role: "minimize" }, { ...closeItem(), label: "Close Window" }],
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

export function buildAppMenu(
  logger: Logger,
  onAsk: (ask: MenuAsk) => void,
): Menu {
  const isMac = process.platform === "darwin";
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [macAppMenu(onAsk)] : []),
    fileMenu(isMac),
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
    windowMenu(isMac),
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
