import type { Logger } from "@repo/logging/logger";
import {
  isQuitAnswer,
  QUIT_ANSWER_MESSAGE,
  QUIT_REQUEST_MESSAGE,
  type QuitDecision,
  type QuitSubject,
} from "@repo/sdk/electron-bridge";
import { ipcMain, type IpcMainEvent } from "electron";

import { isTrustedSender } from "./ipc-sender.js";

const AGREEMENT_MS = 5000;

export type QuitBrokerOptions = {
  logger: Pick<Logger, "warn">;
  isTrustedOrigin(origin: string): boolean;
  answerWithinMs: number;
  onAsking(): void;
};

export type QuitContents = {
  on(event: "did-navigate", listener: () => void): unknown;
  on(event: "render-process-gone", listener: () => void): unknown;
  on(event: "destroyed", listener: () => void): unknown;
  send(channel: typeof QUIT_REQUEST_MESSAGE, subject: QuitSubject): void;
};

type Question = {
  subject: QuitSubject;
  contents: QuitContents;
  decision: Promise<QuitDecision>;
  decide(decision: QuitDecision): void;
  timer: NodeJS.Timeout | null;
};

export class QuitBroker {
  private contents: QuitContents | null = null;
  private question: Question | null = null;
  private agreement: NodeJS.Timeout | null = null;

  public constructor(private readonly options: QuitBrokerOptions) {}

  public listen(): void {
    ipcMain.on(QUIT_ANSWER_MESSAGE, (event, answer: unknown) => {
      this.onAnswer(event, answer);
    });
  }

  public attach(contents: QuitContents): void {
    this.contents = contents;
    const gone = (): void => {
      if (this.question?.contents === contents) {
        this.settle("keep");
      }
    };
    contents.on("did-navigate", gone);
    contents.on("render-process-gone", gone);
    contents.on("destroyed", () => {
      gone();
      if (this.contents === contents) {
        this.contents = null;
      }
    });
  }

  public agree(): void {
    if (this.agreement !== null) {
      clearTimeout(this.agreement);
    }
    this.agreement = setTimeout(() => {
      this.agreement = null;
    }, AGREEMENT_MS);
  }

  public ask(subject: QuitSubject): Promise<QuitDecision> {
    if (this.agreement !== null && subject === "app") {
      this.settle("keep");
      return Promise.resolve("quit");
    }
    if (this.question?.subject === subject) {
      return this.question.decision;
    }
    if (this.question !== null && subject === "window") {
      return Promise.resolve("keep");
    }
    this.settle("keep");
    const contents = this.contents;
    if (contents === null) {
      return Promise.resolve("quit");
    }
    const { promise, resolve } = Promise.withResolvers<QuitDecision>();
    const question: Question = {
      subject,
      contents,
      decision: promise,
      decide: resolve,
      timer: setTimeout(() => {
        this.settle("quit");
      }, this.options.answerWithinMs),
    };
    this.question = question;
    contents.send(QUIT_REQUEST_MESSAGE, subject);
    return promise;
  }

  private onAnswer(event: IpcMainEvent, answer: unknown): void {
    const question = this.question;
    if (question === null || event.sender !== question.contents) {
      return;
    }
    const trusted = isTrustedSender(event, {
      request: "quit answer",
      logger: this.options.logger,
      isTrustedOrigin: (origin) => this.options.isTrustedOrigin(origin),
    });
    if (!trusted || !isQuitAnswer(answer)) {
      return;
    }
    if (answer !== "asking") {
      this.settle(answer);
      return;
    }
    if (question.timer !== null) {
      clearTimeout(question.timer);
      question.timer = null;
      this.options.onAsking();
    }
  }

  private settle(decision: QuitDecision): void {
    const question = this.question;
    if (question === null) {
      return;
    }
    if (question.timer !== null) {
      clearTimeout(question.timer);
    }
    this.question = null;
    question.decide(decision);
  }
}
