import { FULL_SCREEN_MESSAGE } from "@repo/sdk/electron-bridge";

type FullScreenContents = {
  on(event: "did-finish-load", listener: () => void): unknown;
  send(channel: typeof FULL_SCREEN_MESSAGE, fullScreen: boolean): void;
};

export type FullScreenWindow = {
  isFullScreen(): boolean;
  on(event: "enter-full-screen", listener: () => void): unknown;
  on(event: "leave-full-screen", listener: () => void): unknown;
  webContents: FullScreenContents;
};

export function relayFullScreen(window: FullScreenWindow): void {
  const tell = (fullScreen: boolean): void => {
    window.webContents.send(FULL_SCREEN_MESSAGE, fullScreen);
  };
  window.on("enter-full-screen", () => {
    tell(true);
  });
  window.on("leave-full-screen", () => {
    tell(false);
  });
  window.webContents.on("did-finish-load", () => {
    tell(window.isFullScreen());
  });
}
