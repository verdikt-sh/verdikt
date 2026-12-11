import type { Logger } from "@repo/logging/logger";
import {
  PROBLEM_REPORT_MESSAGE,
  PROBLEM_REPORT_REQUEST,
  type ProblemReportAsk,
} from "@repo/sdk/electron-bridge";
import { ipcMain, type IpcMainEvent } from "electron";

import { isTrustedSender } from "./ipc-sender.js";

export type ProblemReportBrokerOptions = {
  logger: Pick<Logger, "warn">;
  isTrustedOrigin(origin: string): boolean;
};

export type ProblemReportContents = {
  on(event: "did-navigate", listener: () => void): unknown;
  on(event: "render-process-gone", listener: () => void): unknown;
  on(event: "destroyed", listener: () => void): unknown;
  send(channel: typeof PROBLEM_REPORT_MESSAGE, ask: ProblemReportAsk): void;
};

export class ProblemReportBroker {
  private waiting: ProblemReportAsk | null = null;
  private readonly listening = new Set<ProblemReportContents>();

  public constructor(private readonly options: ProblemReportBrokerOptions) {}

  public listen(): void {
    ipcMain.on(PROBLEM_REPORT_REQUEST, (event) => {
      this.onRequest(event);
    });
  }

  public attach(contents: ProblemReportContents): void {
    const forget = (): void => {
      this.listening.delete(contents);
    };
    contents.on("did-navigate", forget);
    contents.on("render-process-gone", forget);
    contents.on("destroyed", forget);
  }

  public offer(ask: ProblemReportAsk): void {
    if (this.listening.size === 0) {
      this.waiting = ask;
      return;
    }
    this.waiting = null;
    for (const contents of this.listening) {
      contents.send(PROBLEM_REPORT_MESSAGE, ask);
    }
  }

  private onRequest(event: IpcMainEvent): void {
    const trusted = isTrustedSender(event, {
      request: "problem report request",
      logger: this.options.logger,
      isTrustedOrigin: (origin) => this.options.isTrustedOrigin(origin),
    });
    if (!trusted) {
      return;
    }
    this.listening.add(event.sender);
    const waiting = this.waiting;
    if (waiting !== null) {
      this.waiting = null;
      event.sender.send(PROBLEM_REPORT_MESSAGE, waiting);
    }
  }
}
