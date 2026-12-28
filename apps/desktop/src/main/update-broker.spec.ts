import { EventEmitter } from "node:events";

import {
  APP_MOVE_REQUEST,
  UPDATE_BLOCKED_MESSAGE,
  UPDATE_CHECK_MESSAGE,
  UPDATE_INSTALL_REQUEST,
  UPDATE_READY_MESSAGE,
  UPDATE_REQUEST,
  type UpdateBlock,
} from "@repo/sdk/electron-bridge";
import {
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  type MockInstance,
  vi,
} from "vitest";

import { FakeUpdateDownloader } from "./fake-update-downloader.js";
import { UpdateBroker, UpdateFeeds } from "./update-broker.js";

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

const ORIGIN = "verdikt-app://app";

type FakeContents = EventEmitter & {
  mainFrame: { origin: string };
  send: Mock<(channel: string, version: string) => void>;
};

function fakeContents(): FakeContents {
  return Object.assign(new EventEmitter(), {
    mainFrame: { origin: ORIGIN },
    send: vi.fn<(channel: string, version: string) => void>(),
  });
}

function send(
  channel: string,
  contents: FakeContents,
  value?: unknown,
  frame: { origin: string } = contents.mainFrame,
): void {
  for (const [listened, handler] of listen.mock.calls) {
    if (listened === channel) {
      handler({ sender: contents, senderFrame: frame }, value);
    }
  }
}

describe("UpdateFeeds", () => {
  const SIGNED = {
    platform: "darwin",
    packaged: true,
    disabled: false,
    hasUpdateConfig: true,
    translocated: false,
    inApplicationsFolder: true,
  } as const;

  it.each([
    ["stable", "latest"],
    ["beta", "beta"],
  ] as const)(
    "reads the %s build's feed of its own channel",
    (channel, feed) => {
      expect(new UpdateFeeds().of({ ...SIGNED, channel })).toEqual({
        feed,
        reason: null,
        block: null,
      });
    },
  );

  it.each([
    [
      { channel: "stable", platform: "linux" },
      "the Linux package only tells of a newer release",
    ],
    [
      { channel: "stable", platform: "win32" },
      "Verdikt is not built for win32",
    ],
    [{ channel: "test" }, "a test build never updates itself"],
    [{ channel: "dev", packaged: false }, "the app is not packaged"],
    [{ channel: "stable", disabled: true }, "VERDIKT_DISABLE_UPDATES is set"],
    [
      { channel: "stable", hasUpdateConfig: false },
      "the build is not signed with the Developer ID",
    ],
  ] as const)("reads no feed for %o: %s", (input, reason) => {
    expect(new UpdateFeeds().of({ ...SIGNED, ...input })).toEqual({
      feed: null,
      reason,
      block: "notice-only",
    });
  });

  it.each([
    [
      { translocated: true, inApplicationsFolder: false },
      "the app runs translocated, outside the Applications folder",
    ],
    [
      { translocated: false, inApplicationsFolder: false },
      "the app runs outside the Applications folder",
    ],
  ] as const)(
    "reads no feed, and says the app should move, for %o: %s",
    (input, reason) => {
      expect(
        new UpdateFeeds().of({ ...SIGNED, channel: "beta", ...input }),
      ).toEqual({ feed: null, reason, block: "outside-applications" });
    },
  );

  it("asks no move of a build that would not update in place anyway", () => {
    expect(
      new UpdateFeeds().of({
        ...SIGNED,
        channel: "stable",
        hasUpdateConfig: false,
        translocated: true,
        inApplicationsFolder: false,
      }),
    ).toMatchObject({ feed: null, block: "notice-only" });
  });
});

describe("UpdateBroker", () => {
  let downloader: FakeUpdateDownloader;
  let download: MockInstance<FakeUpdateDownloader["download"]>;
  let contents: FakeContents;
  let quit: Mock<() => void>;
  let warn: Mock<(message: string) => void>;
  let error: Mock<(message: string) => void>;
  let moveToApplications: Mock<() => void>;

  function broker(block: UpdateBlock | null = null): UpdateBroker {
    const created = new UpdateBroker({
      logger: { info: vi.fn(), warn, error },
      isTrustedOrigin: (origin) => origin === ORIGIN,
      downloader,
      block: Promise.resolve(block),
      quit,
      moveToApplications,
    });
    created.listen();
    created.attach(contents);
    return created;
  }

  async function downloaded(version = "0.8.0"): Promise<void> {
    send(UPDATE_REQUEST, contents, version);
    await vi.waitFor(() => {
      expect(contents.send).toHaveBeenCalledWith(UPDATE_READY_MESSAGE, version);
    });
  }

  beforeEach(() => {
    listen.mockReset();
    downloader = new FakeUpdateDownloader();
    download = vi.spyOn(downloader, "download");
    contents = fakeContents();
    quit = vi.fn();
    warn = vi.fn();
    error = vi.fn();
    moveToApplications = vi.fn();
  });

  it("tells the page why updates in place are blocked, and downloads nothing", async () => {
    broker("outside-applications");
    await vi.waitFor(() => {
      expect(contents.send).toHaveBeenCalledWith(
        UPDATE_BLOCKED_MESSAGE,
        "outside-applications",
      );
    });
    contents.send.mockClear();

    send(UPDATE_REQUEST, contents, "0.8.0");

    expect(contents.send).toHaveBeenCalledWith(
      UPDATE_BLOCKED_MESSAGE,
      "outside-applications",
    );
    expect(download).not.toHaveBeenCalled();
  });

  it("moves the app to the Applications folder when the page asks while updates are blocked", async () => {
    broker("outside-applications");
    await vi.waitFor(() => {
      expect(contents.send).toHaveBeenCalled();
    });

    send(APP_MOVE_REQUEST, contents);

    expect(moveToApplications).toHaveBeenCalledOnce();
  });

  it("moves nothing when updates in place are not blocked", async () => {
    broker();
    await Promise.resolve();

    send(APP_MOVE_REQUEST, contents);

    expect(moveToApplications).not.toHaveBeenCalled();
  });

  it("moves nothing when the build only tells of a newer release", async () => {
    broker("notice-only");
    await vi.waitFor(() => {
      expect(contents.send).toHaveBeenCalled();
    });

    send(APP_MOVE_REQUEST, contents);

    expect(moveToApplications).not.toHaveBeenCalled();
  });

  it("asks the page to check for updates now", () => {
    broker().checkNow();

    expect(contents.send).toHaveBeenCalledWith(UPDATE_CHECK_MESSAGE);
  });

  it("refuses a move request from another origin", async () => {
    broker("outside-applications");
    await vi.waitFor(() => {
      expect(contents.send).toHaveBeenCalled();
    });

    send(APP_MOVE_REQUEST, contents, undefined, {
      origin: "https://evil.test",
    });

    expect(moveToApplications).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });

  it("downloads the release the page names, then tells the page", async () => {
    broker();

    await downloaded("0.8.0-beta.2");

    expect(download).toHaveBeenCalledWith("0.8.0-beta.2");
  });

  it("prepares a release for a command, waiting for its download", async () => {
    await expect(broker().prepareInstall("0.8.0")).resolves.toBe("done");
    expect(download).toHaveBeenCalledExactlyOnceWith("0.8.0");
  });

  it("prepares a release already downloaded without a second download", async () => {
    const updates = broker();
    await downloaded();
    await expect(updates.prepareInstall("0.8.0")).resolves.toBe("done");
    expect(download).toHaveBeenCalledOnce();
  });

  it("says why it cannot prepare a release", async () => {
    await expect(broker("notice-only").prepareInstall("0.8.0")).resolves.toBe(
      "notice-only",
    );
    expect(download).not.toHaveBeenCalled();
    download.mockResolvedValueOnce(null);
    await expect(broker().prepareInstall("0.8.0")).resolves.toBe("failed");
  });

  it("tells the page nothing when there is nothing to download", async () => {
    download.mockResolvedValueOnce(null);
    broker();

    send(UPDATE_REQUEST, contents, "0.8.0");
    await vi.waitFor(() => {
      expect(download).toHaveBeenCalledOnce();
    });
    await Promise.resolve();

    expect(contents.send).not.toHaveBeenCalled();
  });

  it("refuses a version no release is tagged with, so the feed URL stays under the releases", () => {
    broker();

    send(UPDATE_REQUEST, contents, "0.8.0/../../evil");

    expect(download).not.toHaveBeenCalled();
  });

  it("refuses a request from another origin", () => {
    broker();

    send(UPDATE_REQUEST, contents, "0.8.0", { origin: "https://evil.test" });

    expect(download).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });

  it("downloads a release once, and tells a page that asks again that it is ready", async () => {
    broker();
    await downloaded();
    contents.send.mockClear();

    send(UPDATE_REQUEST, contents, "0.8.0");

    expect(contents.send).toHaveBeenCalledWith(UPDATE_READY_MESSAGE, "0.8.0");
    expect(download).toHaveBeenCalledOnce();
  });

  it("does not start a second download of the same release while one runs", async () => {
    const { promise, resolve } = Promise.withResolvers<string | null>();
    download.mockReturnValueOnce(promise);
    broker();

    send(UPDATE_REQUEST, contents, "0.8.0");
    send(UPDATE_REQUEST, contents, "0.8.0");
    resolve("0.8.0");

    await vi.waitFor(() => {
      expect(contents.send).toHaveBeenCalledWith(UPDATE_READY_MESSAGE, "0.8.0");
    });
    expect(download).toHaveBeenCalledOnce();
  });

  it("downloads a newer release named during a download once that download ends", async () => {
    const { promise, resolve } = Promise.withResolvers<string | null>();
    download.mockReturnValueOnce(promise);
    broker();

    send(UPDATE_REQUEST, contents, "0.8.0");
    send(UPDATE_REQUEST, contents, "0.9.0");
    resolve("0.8.0");
    await vi.waitFor(() => {
      expect(download).toHaveBeenCalledWith("0.9.0");
    });
    await downloaded("0.9.0");

    expect(download).toHaveBeenCalledTimes(2);
  });

  it("logs a failed download, says nothing to the page, and tries again when asked again", async () => {
    download.mockRejectedValueOnce(new Error("404"));
    broker();

    send(UPDATE_REQUEST, contents, "0.8.0");
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith("update download failed", {
        version: "0.8.0",
        err: new Error("404"),
      });
    });
    expect(contents.send).not.toHaveBeenCalled();

    await downloaded();
  });

  it("quits to install once the page asks, and installs as the quit ends", async () => {
    const updates = broker();
    await downloaded();

    send(UPDATE_INSTALL_REQUEST, contents);
    expect(quit).toHaveBeenCalledOnce();

    updates.exit(quit);

    expect(downloader.installed).toBe("0.8.0");
    expect(quit).toHaveBeenCalledOnce();
  });

  it("only quits when the user kept the app open the time it asked", async () => {
    const updates = broker();
    await downloaded();
    send(UPDATE_INSTALL_REQUEST, contents);

    updates.kept();
    updates.exit(quit);

    expect(downloader.installed).toBeNull();
    expect(quit).toHaveBeenCalledTimes(2);
  });

  it("ignores an install request before a release is downloaded", () => {
    const updates = broker();

    send(UPDATE_INSTALL_REQUEST, contents);
    updates.exit(quit);

    expect(downloader.installed).toBeNull();
    expect(quit).toHaveBeenCalledOnce();
  });

  it("ignores an install request while a newer release downloads", async () => {
    const updates = broker();
    await downloaded();
    download.mockReturnValueOnce(new Promise(() => undefined));
    send(UPDATE_REQUEST, contents, "0.9.0");

    send(UPDATE_INSTALL_REQUEST, contents);
    updates.exit(quit);

    expect(downloader.installed).toBeNull();
    expect(quit).toHaveBeenCalledOnce();
  });
});
