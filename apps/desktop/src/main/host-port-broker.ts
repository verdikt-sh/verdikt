import type { Logger } from "@repo/logging/logger";
import {
  HOST_EXTRA_PORT_MESSAGE,
  HOST_EXTRA_PORT_REQUEST,
  HOST_LOST_MESSAGE,
  HOST_PORT_MESSAGE,
  HOST_PORT_REQUEST,
  HOST_RESTART_REQUEST,
} from "@repo/sdk/electron-bridge";
import {
  ipcMain,
  type IpcMainEvent,
  MessageChannelMain,
  type MessagePortMain,
  type WebContents,
} from "electron";

import type { HostSupervisor } from "./host-supervisor.js";
import { isTrustedSender } from "./ipc-sender.js";

export type HostPortBrokerOptions = {
  supervisor: HostSupervisor;
  logger: Logger;
  isTrustedOrigin(origin: string): boolean;
  extraPorts: boolean;
};

type PortKind = "own" | "extra";

type PortChannel = {
  request: string;
  ownsThePage: boolean;
  give(contents: WebContents, port: MessagePortMain): void;
};

const CHANNELS: Record<PortKind, PortChannel> = {
  own: {
    request: "host port request",
    ownsThePage: true,
    give: (contents, port) =>
      contents.postMessage(HOST_PORT_MESSAGE, null, [port]),
  },
  extra: {
    request: "extra host port request",
    ownsThePage: false,
    give: (contents, port) =>
      contents.postMessage(HOST_EXTRA_PORT_MESSAGE, null, [port]),
  },
};

export class HostPortBroker {
  private readonly pages = new Map<WebContents, Set<PortKind>>();

  public constructor(private readonly options: HostPortBrokerOptions) {}

  public listen(): void {
    this.options.supervisor.onRestartReady(() => this.reconnect());
    this.options.supervisor.onLost(() => this.hostLost());
    ipcMain.on(HOST_PORT_REQUEST, (event) => this.onRequest(event, "own"));
    ipcMain.on(HOST_RESTART_REQUEST, (event) => this.onRestart(event));
    if (this.options.extraPorts) {
      ipcMain.on(HOST_EXTRA_PORT_REQUEST, (event) =>
        this.onRequest(event, "extra"),
      );
    }
  }

  private reconnect(): void {
    for (const [contents, kinds] of this.pages) {
      for (const kind of kinds) {
        this.connect(contents, kind);
      }
    }
  }

  private hostLost(): void {
    for (const [contents, kinds] of this.pages) {
      if (ownsThePage(kinds)) {
        this.tellLost(contents);
      }
    }
  }

  private onRestart(event: IpcMainEvent): void {
    if (
      isTrustedSender({ event, request: "host restart request" }, this.options)
    ) {
      if (!this.options.supervisor.isLost()) {
        this.connect(event.sender, "own");
        return;
      }
      this.options.logger.info("the page asked to restart the lost host");
      this.options.supervisor.restart();
    }
  }

  private onRequest(event: IpcMainEvent, kind: PortKind): void {
    if (
      !isTrustedSender({ event, request: CHANNELS[kind].request }, this.options)
    ) {
      return;
    }
    this.hold(event.sender, kind);
    this.connect(event.sender, kind);
  }

  private hold(contents: WebContents, kind: PortKind): void {
    const kinds = this.pages.get(contents);
    if (kinds !== undefined) {
      kinds.add(kind);
      return;
    }
    this.pages.set(contents, new Set([kind]));
    contents.once("destroyed", () => this.forget(contents));
  }

  private forget(contents: WebContents): void {
    const kinds = this.pages.get(contents);
    this.pages.delete(contents);
    if (kinds !== undefined && ownsThePage(kinds)) {
      this.options.supervisor.pageGone();
    }
  }

  private tellLost(contents: WebContents): void {
    if (contents.isDestroyed()) {
      this.forget(contents);
      return;
    }
    contents.send(HOST_LOST_MESSAGE);
  }

  private connect(contents: WebContents, kind: PortKind): void {
    if (contents.isDestroyed()) {
      this.forget(contents);
      return;
    }
    if (this.options.supervisor.isLost()) {
      this.tellLost(contents);
      return;
    }
    const { port1, port2 } = new MessageChannelMain();
    this.options.supervisor.connect(port1);
    CHANNELS[kind].give(contents, port2);
    this.options.logger.info("gave the page a host port", { kind });
  }
}

function ownsThePage(kinds: ReadonlySet<PortKind>): boolean {
  return [...kinds].some((kind) => CHANNELS[kind].ownsThePage);
}
