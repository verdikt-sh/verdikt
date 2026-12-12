import { access } from "node:fs/promises";
import { join } from "node:path";

import type { ReleaseChannel } from "@repo/host/host-protocol";
import type { Logger } from "@repo/logging/logger";
import { app } from "electron";

import { ElectronUpdateDownloader } from "./electron-update-downloader.js";
import { UpdateBroker, UpdateFeeds, type UpdateFeed } from "./update-broker.js";

const RELEASES_DOWNLOAD_URL =
  "https://github.com/verdikt-sh/verdikt/releases/download";
const UPDATE_CONFIG_FILE = "app-update.yml";

export type AppUpdatesOptions = {
  logger: Pick<Logger, "info" | "warn" | "error">;
  isTrustedOrigin(origin: string): boolean;
  channel: ReleaseChannel;
  quit(): void;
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

async function appUpdateFeed(
  options: AppUpdatesOptions,
): Promise<UpdateFeed | null> {
  const choice = new UpdateFeeds().of({
    platform: process.platform,
    channel: options.channel,
    packaged: app.isPackaged,
    disabled: process.env.VERDIKT_DISABLE_UPDATES === "1",
    hasUpdateConfig: await hasUpdateConfig(),
  });
  if (choice.reason !== null) {
    options.logger.info("updates in place are off", { reason: choice.reason });
  }
  return choice.feed;
}

export function appUpdates(options: AppUpdatesOptions): UpdateBroker {
  return new UpdateBroker({
    logger: options.logger,
    isTrustedOrigin: (origin) => options.isTrustedOrigin(origin),
    downloader: new ElectronUpdateDownloader({
      logger: options.logger,
      feed: appUpdateFeed(options),
      releasesUrl: RELEASES_DOWNLOAD_URL,
      load: async () => (await import("electron-updater")).autoUpdater,
    }),
    quit: () => {
      options.quit();
    },
  });
}
