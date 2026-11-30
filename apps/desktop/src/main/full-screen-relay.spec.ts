import { EventEmitter } from "node:events";

import { FULL_SCREEN_MESSAGE } from "@repo/sdk/electron-bridge";
import { describe, expect, it, vi } from "vitest";

import { relayFullScreen } from "./full-screen-relay.js";

function fakeWindow(fullScreen: boolean) {
  const contents = Object.assign(new EventEmitter(), {
    send: vi.fn<(channel: string, fullScreen: boolean) => void>(),
  });
  const window = Object.assign(new EventEmitter(), {
    isFullScreen: () => fullScreen,
    webContents: contents,
  });
  return { window, contents };
}

describe("relayFullScreen", () => {
  it("tells the page when the window enters or leaves full screen", () => {
    const { window, contents } = fakeWindow(false);
    relayFullScreen(window);

    window.emit("enter-full-screen");
    window.emit("leave-full-screen");

    expect(contents.send.mock.calls).toEqual([
      [FULL_SCREEN_MESSAGE, true],
      [FULL_SCREEN_MESSAGE, false],
    ]);
  });

  it("tells a page that loads whether the window already is in full screen", () => {
    const { window, contents } = fakeWindow(true);
    relayFullScreen(window);

    contents.emit("did-finish-load");

    expect(contents.send.mock.calls).toEqual([[FULL_SCREEN_MESSAGE, true]]);
  });
});
