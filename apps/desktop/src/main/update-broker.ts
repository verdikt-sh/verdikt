import type { ReleaseChannel } from "@repo/host/host-protocol";
import type { Logger } from "@repo/logging/logger";
import {
  isReleaseVersion,
  UPDATE_INSTALL_REQUEST,
  UPDATE_READY_MESSAGE,
  UPDATE_REQUEST,
} from "@repo/sdk/electron-bridge";
import { ipcMain, type IpcMainEvent } from "electron";

import { isTrustedSender } from "./ipc-sender.js";

export type UpdateFeed = "latest" | "beta";

const FEEDS: Readonly<Record<ReleaseChannel, UpdateFeed | null>> = {
  stable: "latest",
  beta: "beta",
  test: null,
  dev: null,
};

type UpdatePlatform = "darwin" | "linux";

const PLATFORM_REFUSALS: Readonly<Record<UpdatePlatform, string | null>> = {
  darwin: null,
  linux: "the Linux package only tells of a newer release",
};

function isUpdatePlatform(platform: string): platform is UpdatePlatform {
  return Object.hasOwn(PLATFORM_REFUSALS, platform);
}

export type UpdateFeedInput = {
  platform: NodeJS.Platform;
  channel: ReleaseChannel;
  packaged: boolean;
  disabled: boolean;
  hasUpdateConfig: boolean;
};

export type UpdateFeedChoice =
  | { feed: UpdateFeed; reason: null }
  | { feed: null; reason: string };

export class UpdateFeeds {
  public of(input: UpdateFeedInput): UpdateFeedChoice {
    if (!isUpdatePlatform(input.platform)) {
      return this.off(`Verdikt is not built for ${input.platform}`);
    }
    const refusal = PLATFORM_REFUSALS[input.platform];
    if (refusal !== null) {
      return this.off(refusal);
    }
    if (!input.packaged) {
      return this.off("the app is not packaged");
    }
    const feed = FEEDS[input.channel];
    if (feed === null) {
      return this.off("a test build never updates itself");
    }
    if (input.disabled) {
      return this.off("VERDIKT_DISABLE_UPDATES is set");
    }
    if (!input.hasUpdateConfig) {
      return this.off("the build is not signed with the Developer ID");
    }
    return { feed, reason: null };
  }

  private off(reason: string): UpdateFeedChoice {
    return { feed: null, reason };
  }
}

export type UpdateDownloader = {
  download(version: string): Promise<string | null>;
  install(): void;
};

export type UpdateContents = {
  on(event: "destroyed", listener: () => void): unknown;
  send(channel: typeof UPDATE_READY_MESSAGE, version: string): void;
};

export type UpdateBrokerOptions = {
  logger: Pick<Logger, "info" | "warn" | "error">;
  isTrustedOrigin(origin: string): boolean;
  downloader: UpdateDownloader;
  quit(): void;
};

export class UpdateBroker {
  private contents: UpdateContents | null = null;
  private downloading: string | null = null;
  private next: string | null = null;
  private downloaded: string | null = null;
  private installing = false;

  public constructor(private readonly options: UpdateBrokerOptions) {}

  public listen(): void {
    ipcMain.on(UPDATE_REQUEST, (event, version: unknown) => {
      this.onRequest(event, version);
    });
    ipcMain.on(UPDATE_INSTALL_REQUEST, (event) => {
      this.onInstallRequest(event);
    });
  }

  public attach(contents: UpdateContents): void {
    this.contents = contents;
    contents.on("destroyed", () => {
      if (this.contents === contents) {
        this.contents = null;
      }
    });
  }

  public kept(): void {
    this.installing = false;
  }

  public exit(quit: () => void): void {
    if (!this.installing || this.downloaded === null) {
      quit();
      return;
    }
    this.options.downloader.install();
  }

  private trusted(event: IpcMainEvent, request: string): boolean {
    return isTrustedSender(event, {
      request,
      logger: this.options.logger,
      isTrustedOrigin: (origin) => this.options.isTrustedOrigin(origin),
    });
  }

  private onRequest(event: IpcMainEvent, version: unknown): void {
    if (!this.trusted(event, "update request") || !isReleaseVersion(version)) {
      return;
    }
    if (this.downloaded === version) {
      this.contents?.send(UPDATE_READY_MESSAGE, version);
      return;
    }
    if (this.downloading === null) {
      this.start(version);
    } else if (this.downloading !== version) {
      this.next = version;
    }
  }

  private onInstallRequest(event: IpcMainEvent): void {
    if (!this.trusted(event, "update install request")) {
      return;
    }
    if (this.downloaded === null || this.downloading !== null) {
      return;
    }
    this.installing = true;
    this.options.quit();
  }

  private start(version: string): void {
    this.downloading = version;
    void this.download(version).finally(() => {
      this.downloading = null;
      const next = this.next;
      this.next = null;
      if (next !== null && next !== this.downloaded) {
        this.start(next);
      }
    });
  }

  private async download(version: string): Promise<void> {
    const { logger } = this.options;
    try {
      const downloaded = await this.options.downloader.download(version);
      if (downloaded === null) {
        return;
      }
      this.downloaded = downloaded;
      logger.info("update downloaded, installs on quit", {
        version: downloaded,
      });
      this.contents?.send(UPDATE_READY_MESSAGE, downloaded);
    } catch (error) {
      logger.error("update download failed", { version, err: error });
    }
  }
}
