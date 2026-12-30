import type { Logger } from "@repo/logging/logger";
import {
  APP_LINK_MESSAGE,
  APP_LINK_REQUEST,
  type AppLink,
} from "@repo/sdk/electron-bridge";
import { ipcMain, type IpcMainEvent } from "electron";

import { isTrustedSender } from "./ipc-sender.js";

export type DeepLinkBrokerOptions = {
  logger: Pick<Logger, "warn">;
  isTrustedOrigin(origin: string): boolean;
};

export type DeepLinkContents = {
  on(event: "did-navigate", listener: () => void): unknown;
  on(event: "render-process-gone", listener: () => void): unknown;
  on(event: "destroyed", listener: () => void): unknown;
  send(channel: typeof APP_LINK_MESSAGE, link: AppLink): void;
};

export class DeepLinkBroker {
  private waiting: AppLink | null = null;
  private readonly listening = new Set<DeepLinkContents>();

  public constructor(private readonly options: DeepLinkBrokerOptions) {}

  public listen(): void {
    ipcMain.on(APP_LINK_REQUEST, (event) => {
      this.onRequest(event);
    });
  }

  public attach(contents: DeepLinkContents): void {
    const forget = (): void => {
      this.listening.delete(contents);
    };
    contents.on("did-navigate", forget);
    contents.on("render-process-gone", forget);
    contents.on("destroyed", forget);
  }

  public offer(link: AppLink): void {
    if (this.listening.size === 0) {
      this.waiting = link;
      return;
    }
    this.waiting = null;
    for (const contents of this.listening) {
      contents.send(APP_LINK_MESSAGE, link);
    }
  }

  private onRequest(event: IpcMainEvent): void {
    const trusted = isTrustedSender(
      { event, request: "app link request" },
      this.options,
    );
    if (!trusted) {
      return;
    }
    this.listening.add(event.sender);
    const waiting = this.waiting;
    if (waiting !== null) {
      this.waiting = null;
      event.sender.send(APP_LINK_MESSAGE, waiting);
    }
  }
}
