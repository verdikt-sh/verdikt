import { EventEmitter } from "node:events";

import { createPinoLogger } from "@repo/logging/logger";
import { UPDATE_REQUEST } from "@repo/sdk/electron-bridge";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import {
  ElectronUpdateDownloader,
  type Updater,
} from "./electron-update-downloader.js";
import { FakeUpdateDownloader } from "./fake-update-downloader.js";
import {
  UpdateBroker,
  type UpdateDownloader,
  type UpdateFeed,
} from "./update-broker.js";

const listen = vi.hoisted(() =>
  vi.fn<
    (
      channel: string,
      handler: (event: unknown, value?: unknown) => void,
    ) => void
  >(),
);

vi.mock("electron", () => ({
  ipcMain: { on: listen },
}));

const RELEASES = "https://github.com/verdikt-sh/verdikt/releases/download";

type FakeUpdater = Updater & {
  setFeedURL: Mock<Updater["setFeedURL"]>;
  checkForUpdates: Mock<Updater["checkForUpdates"]>;
  downloadUpdate: Mock<Updater["downloadUpdate"]>;
  quitAndInstall: Mock<Updater["quitAndInstall"]>;
};

function fakeUpdater(): FakeUpdater {
  let offered = "0.0.0";
  return {
    autoDownload: true,
    autoInstallOnAppQuit: false,
    logger: null,
    setFeedURL: vi.fn((options) => {
      offered = options.url.slice(options.url.lastIndexOf("/v") + 2);
    }),
    checkForUpdates: vi.fn(() =>
      Promise.resolve({
        isUpdateAvailable: true,
        updateInfo: { version: offered },
      }),
    ),
    downloadUpdate: vi.fn(() => Promise.resolve([])),
    quitAndInstall: vi.fn(),
  };
}

describe("ElectronUpdateDownloader", () => {
  let updater: FakeUpdater;
  let load: Mock<() => Promise<Updater>>;

  function downloader(
    feed: UpdateFeed | null = "latest",
  ): ElectronUpdateDownloader {
    return new ElectronUpdateDownloader({
      logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      feed: Promise.resolve(feed),
      releasesUrl: RELEASES,
      load,
    });
  }

  beforeEach(() => {
    updater = fakeUpdater();
    load = vi.fn(() => Promise.resolve<Updater>(updater));
  });

  it("downloads from the named release's own feed of the build's channel, never on its own", async () => {
    await expect(downloader("beta").download("0.8.0-beta.2")).resolves.toBe(
      "0.8.0-beta.2",
    );

    expect(updater.setFeedURL).toHaveBeenCalledWith({
      provider: "generic",
      url: `${RELEASES}/v0.8.0-beta.2`,
      channel: "beta",
    });
    expect(updater.downloadUpdate).toHaveBeenCalledOnce();
    expect(updater).toMatchObject({
      autoDownload: false,
      autoInstallOnAppQuit: true,
    });
  });

  it("downloads nothing and loads nothing when the build reads no feed", async () => {
    await expect(downloader(null).download("0.8.0")).resolves.toBeNull();

    expect(load).not.toHaveBeenCalled();
  });

  it("downloads nothing when the feed offers no newer version", async () => {
    updater.checkForUpdates.mockResolvedValueOnce({
      isUpdateAvailable: false,
      updateInfo: { version: "0.7.0" },
    });

    await expect(downloader().download("0.8.0")).resolves.toBeNull();

    expect(updater.downloadUpdate).not.toHaveBeenCalled();
  });

  it("loads the updater again after a failed load", async () => {
    load.mockRejectedValueOnce(new Error("missing module"));
    const downloads = downloader();

    await expect(downloads.download("0.8.0")).rejects.toThrow("missing module");

    await expect(downloads.download("0.8.0")).resolves.toBe("0.8.0");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("installs only what it downloaded", async () => {
    const downloads = downloader();
    downloads.install();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();

    await downloads.download("0.8.0");
    downloads.install();

    expect(updater.quitAndInstall).toHaveBeenCalledOnce();
  });
});

const SQUIRREL_ERROR = "Cannot update while running on a read-only volume";

type SquirrelUpdater = FakeUpdater & { squirrelFails(error: Error): void };

function squirrelUpdater(): SquirrelUpdater {
  const native = new EventEmitter();
  const updater: SquirrelUpdater = {
    ...fakeUpdater(),
    downloadUpdate: vi.fn(
      () =>
        new Promise((_resolve, reject) => {
          native.once("error", (error: Error) => {
            updater.logger?.warn(error);
            reject(error);
          });
        }),
    ),
    squirrelFails: (error) => {
      native.emit("error", error);
    },
  };
  return updater;
}

type LogRecord = { level: string; msg: string; version?: string };

function memoryLogger(): {
  logger: ReturnType<typeof createPinoLogger>;
  records(): LogRecord[];
} {
  const lines: string[] = [];
  return {
    logger: createPinoLogger({
      level: "info",
      bindings: {},
      destination: { write: (line) => lines.push(line) },
    }),
    records: () => lines.map((line) => JSON.parse(line) as LogRecord),
  };
}

function request(version: string): void {
  const contents = { mainFrame: { origin: "verdikt-app://app" } };
  for (const [channel, handler] of listen.mock.calls) {
    if (channel === UPDATE_REQUEST) {
      handler({ sender: contents, senderFrame: contents.mainFrame }, version);
    }
  }
}

describe("ElectronUpdateDownloader, when Squirrel.Mac fails", () => {
  it("logs the error electron-updater hands its logger as a readable warning", async () => {
    const updater = squirrelUpdater();
    const log = memoryLogger();
    const download = new ElectronUpdateDownloader({
      logger: log.logger,
      feed: Promise.resolve("latest"),
      releasesUrl: RELEASES,
      load: () => Promise.resolve<Updater>(updater),
    }).download("0.8.0");
    await vi.waitFor(() => {
      expect(updater.logger).not.toBeNull();
    });

    expect(() => {
      updater.squirrelFails(new Error(SQUIRREL_ERROR));
    }).not.toThrow();

    await expect(download).rejects.toThrow(SQUIRREL_ERROR);
    expect(log.records()).toContainEqual(
      expect.objectContaining({ level: "warn", msg: SQUIRREL_ERROR }),
    );
  });

  it("lets the broker log the failed download and take a later version", async () => {
    const updater = squirrelUpdater();
    const log = memoryLogger();
    new UpdateBroker({
      logger: log.logger,
      isTrustedOrigin: () => true,
      downloader: new ElectronUpdateDownloader({
        logger: log.logger,
        feed: Promise.resolve("latest"),
        releasesUrl: RELEASES,
        load: () => Promise.resolve<Updater>(updater),
      }),
      block: Promise.resolve(null),
      quit: vi.fn(),
      moveToApplications: vi.fn(),
    }).listen();
    request("0.8.0");
    await vi.waitFor(() => {
      expect(updater.logger).not.toBeNull();
    });

    updater.squirrelFails(new Error(SQUIRREL_ERROR));

    await vi.waitFor(() => {
      expect(log.records()).toContainEqual(
        expect.objectContaining({
          level: "error",
          msg: "update download failed",
          version: "0.8.0",
        }),
      );
    });
    request("0.8.1");
    await vi.waitFor(() => {
      expect(updater.setFeedURL).toHaveBeenLastCalledWith(
        expect.objectContaining({ url: `${RELEASES}/v0.8.1` }),
      );
    });
  });
});

type ContractCase = {
  make(offers: boolean): UpdateDownloader;
  installed(): boolean;
};

function electronCase(): ContractCase {
  const updater = fakeUpdater();
  return {
    make: (offers) => {
      updater.checkForUpdates.mockResolvedValue({
        isUpdateAvailable: offers,
        updateInfo: { version: "0.8.0" },
      });
      return new ElectronUpdateDownloader({
        logger: {
          debug: vi.fn(),
          info: vi.fn(),
          warn: vi.fn(),
          error: vi.fn(),
        },
        feed: Promise.resolve("latest"),
        releasesUrl: RELEASES,
        load: () => Promise.resolve<Updater>(updater),
      });
    },
    installed: () => updater.quitAndInstall.mock.calls.length > 0,
  };
}

function fakeCase(): ContractCase {
  let fake = new FakeUpdateDownloader();
  return {
    make: (offers) => {
      fake = new FakeUpdateDownloader(offers);
      return fake;
    },
    installed: () => fake.installed !== null,
  };
}

describe.each([
  ["ElectronUpdateDownloader", electronCase],
  ["FakeUpdateDownloader", fakeCase],
])("%s, as an UpdateDownloader", (_name, contractCase) => {
  it("hands back the version it downloaded", async () => {
    const downloads = contractCase().make(true);

    await expect(downloads.download("0.8.0")).resolves.toBe("0.8.0");
  });

  it("hands back nothing when no newer version is offered, and installs nothing", async () => {
    const subject = contractCase();
    const downloads = subject.make(false);

    await expect(downloads.download("0.8.0")).resolves.toBeNull();
    downloads.install();

    expect(subject.installed()).toBe(false);
  });

  it("installs what it downloaded", async () => {
    const subject = contractCase();
    const downloads = subject.make(true);

    await downloads.download("0.8.0");
    downloads.install();

    expect(subject.installed()).toBe(true);
  });
});
