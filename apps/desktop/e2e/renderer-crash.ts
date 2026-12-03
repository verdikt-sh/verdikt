import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  chromium,
  type ElectronApplication,
  type Page,
} from "@playwright/test";

import { waitForLine } from "./log-files.js";

const DEVTOOLS_PORT_FILE = "DevToolsActivePort";

export async function crashRenderer(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer();
  });
}

async function killRenderer(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    const pid = BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId();
    if (pid !== undefined && pid > 0) {
      process.kill(pid, "SIGKILL");
    }
  });
}

export async function withPageAfterCrash<T>(
  app: ElectronApplication,
  use: (page: Page) => Promise<T>,
): Promise<T> {
  const { userData, logs } = await app.evaluate(({ app: electronApp }) => ({
    userData: electronApp.getPath("userData"),
    logs: electronApp.getPath("logs"),
  }));
  await killRenderer(app);
  await waitForLine(logs, {
    file: "main.log",
    match: (line) => line.msg === "reloading the crashed renderer",
  });
  const [port] = readFileSync(join(userData, DEVTOOLS_PORT_FILE), "utf8").split(
    "\n",
  );
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  try {
    const [page] = browser.contexts().flatMap((context) => context.pages());
    if (page === undefined) {
      throw new Error("no page to connect to after the renderer crashed");
    }
    await page.waitForLoadState();
    return await use(page);
  } finally {
    await browser.close();
  }
}
