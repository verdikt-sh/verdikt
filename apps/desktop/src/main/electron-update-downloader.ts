import type { Logger as UpdaterLogger } from "electron-updater";

import type { UpdateDownloader, UpdateFeed } from "./update-broker.js";
import { type DownloaderLogger, updaterLogger } from "./updater-logger.js";

export type Updater = {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: UpdaterLogger | null;
  setFeedURL(options: {
    provider: "generic";
    url: string;
    channel: UpdateFeed;
  }): void;
  checkForUpdates(): Promise<{
    isUpdateAvailable: boolean;
    updateInfo: { version: string };
  } | null>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(): void;
};

export type ElectronUpdateDownloaderOptions = {
  logger: DownloaderLogger;
  feed: Promise<UpdateFeed | null>;
  releasesUrl: string;
  load(): Promise<Updater>;
};

export class ElectronUpdateDownloader implements UpdateDownloader {
  private updater: Promise<Updater> | null = null;
  private ready: Updater | null = null;

  public constructor(
    private readonly options: ElectronUpdateDownloaderOptions,
  ) {}

  public async download(version: string): Promise<string | null> {
    const feed = await this.options.feed;
    if (feed === null) {
      return null;
    }
    const updater = await this.loaded();
    updater.setFeedURL({
      provider: "generic",
      url: `${this.options.releasesUrl}/v${version}`,
      channel: feed,
    });
    const check = await updater.checkForUpdates();
    if (check === null || !check.isUpdateAvailable) {
      this.options.logger.info("no update to download", { version });
      return null;
    }
    await updater.downloadUpdate();
    this.ready = updater;
    return check.updateInfo.version;
  }

  public install(): void {
    this.ready?.quitAndInstall();
  }

  private loaded(): Promise<Updater> {
    this.updater ??= this.options.load().then(
      (updater) => {
        updater.autoDownload = false;
        updater.autoInstallOnAppQuit = true;
        updater.logger = updaterLogger(this.options.logger);
        return updater;
      },
      (error: unknown) => {
        this.updater = null;
        throw error;
      },
    );
    return this.updater;
  }
}
