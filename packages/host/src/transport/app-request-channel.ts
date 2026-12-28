import { randomUUID } from "node:crypto";

import {
  type AppAnswer,
  type AppRequest,
  type AppRequestMessage,
  HOST_APP_REQUEST,
} from "@repo/host/host-protocol";

export interface AppRequestChannelOptions {
  send: (message: AppRequestMessage) => void;
  newRequestId?: () => string;
}

export class AppRequestChannel {
  private readonly waiting = new Map<string, (answer: AppAnswer) => void>();
  private readonly send: (message: AppRequestMessage) => void;
  private readonly newRequestId: () => string;
  private lost = false;

  public constructor({ send, newRequestId }: AppRequestChannelOptions) {
    this.send = send;
    this.newRequestId = newRequestId ?? randomUUID;
  }

  public ask(request: AppRequest): Promise<AppAnswer> {
    if (this.lost) {
      return Promise.resolve("failed");
    }
    const requestId = this.newRequestId();
    const answered = Promise.withResolvers<AppAnswer>();
    this.waiting.set(requestId, answered.resolve);
    this.send({ type: HOST_APP_REQUEST, requestId, request });
    return answered.promise;
  }

  public answered(requestId: string, answer: AppAnswer): void {
    const resolve = this.waiting.get(requestId);
    if (resolve === undefined) {
      return;
    }
    this.waiting.delete(requestId);
    resolve(answer);
  }

  public parentLost(): void {
    this.lost = true;
    for (const resolve of this.waiting.values()) {
      resolve("failed");
    }
    this.waiting.clear();
  }
}
