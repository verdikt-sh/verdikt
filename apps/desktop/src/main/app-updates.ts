import { access } from "node:fs/promises";
import { join } from "node:path";

import type { Logger } from "@repo/logging/logger";
import { app, dialog } from "electron";

import {
  ApplicationsFolderMove,
  isTranslocated,
  readText,
} from "./applications-folder.js";
import type { Channel } from "./channel.js";
import { ElectronUpdateDownloader } from "./electron-update-downloader.js";
import {
  UpdateBroker,
  UpdateFeeds,
  type UpdateFeedChoice,
} from "./update-broker.js";

const RELEASES_DOWNLOAD_URL =
  "https://github.com/verdikt-sh/verdikt/releases/download";
const UPDATE_CONFIG_FILE = "app-update.yml";

export type AppUpdatesOptions = {
  logger: Pick<Logger, "debug" | "info" | "warn" | "error">;
  isTrustedOrigin(origin: string): boolean;
  channel: Channel;
};

export type AppUpdates = {
  broker: UpdateBroker;
  offerMove: () => Promise<void>;
  move: () => Promise<void>;
};

async function hasUpdateConfig(): Promise<boolean> {
  if (!app.isPackaged) {
    return false;
  }
  try {
    await access(join(process.resourcesPath, UPDATE_CONFIG_FILE));
    return true;
  } catch {
    return false;
  }
}

function inApplicationsFolder(): boolean {
  return process.platform !== "darwin" || app.isInApplicationsFolder();
}

async function appUpdateChoice(
  options: AppUpdatesOptions,
): Promise<UpdateFeedChoice> {
  const choice = new UpdateFeeds().of({
    platform: process.platform,
    channel: options.channel.name,
    packaged: app.isPackaged,
    disabled: process.env.VERDIKT_DISABLE_UPDATES === "1",
    hasUpdateConfig: await hasUpdateConfig(),
    translocated: isTranslocated(process.execPath),
    inApplicationsFolder: inApplicationsFolder(),
  });
  if (choice.reason !== null) {
    options.logger.info("updates in place are off", { reason: choice.reason });
  }
  return choice;
}

async function askToMove(productName: string): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    type: "question",
    message: `Move ${productName} to the Applications folder?`,
    detail: `${productName} runs from a copy macOS keeps read-only, so it cannot update itself. Moved to the Applications folder, it updates on its own.`,
    buttons: ["Move to Applications", "Not now"],
    defaultId: 0,
    cancelId: 1,
  });
  return response === 0;
}

export function appUpdates(options: AppUpdatesOptions): AppUpdates {
  const choice = appUpdateChoice(options);
  const mover = new ApplicationsFolderMove({
    logger: options.logger,
    appId: options.channel.appId,
    execPath: process.execPath,
    app,
    ask: () => askToMove(options.channel.productName),
    readFile: readText,
  });
  const broker = new UpdateBroker({
    logger: options.logger,
    isTrustedOrigin: (origin) => options.isTrustedOrigin(origin),
    downloader: new ElectronUpdateDownloader({
      logger: options.logger,
      feed: choice.then(({ feed }) => feed),
      releasesUrl: RELEASES_DOWNLOAD_URL,
      load: async () => (await import("electron-updater")).autoUpdater,
    }),
    block: choice.then(({ block }) => block),
    quit: () => {
      app.quit();
    },
    moveToApplications: () => {
      void mover.move();
    },
  });
  return {
    broker,
    move: () => mover.move(),
    offerMove: async () => {
      if ((await choice).block === "outside-applications") {
        await mover.offer();
      }
    },
  };
}
