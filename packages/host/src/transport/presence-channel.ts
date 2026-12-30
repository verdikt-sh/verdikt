import { randomUUID } from "node:crypto";

import {
  HOST_LOOK_PRESENCE,
  type HostPresence,
  type LookPresenceMessage,
  type PresenceSeenMessage,
} from "@repo/host/host-protocol";

export interface PresenceChannelOptions {
  send: (message: LookPresenceMessage) => void;
  timeoutMs: number;
  newRequestId?: () => string;
}

interface WaitingLook {
  resolve: (presence: HostPresence | null) => void;
  timer: NodeJS.Timeout;
}

export class PresenceChannel {
  private readonly waiting = new Map<string, WaitingLook>();
  private readonly newRequestId: () => string;
  private isLost = false;

  public constructor(private readonly options: PresenceChannelOptions) {
    this.newRequestId = options.newRequestId ?? randomUUID;
  }

  public look(): Promise<HostPresence | null> {
    if (this.isLost) {
      return Promise.resolve(null);
    }
    const requestId = this.newRequestId();
    const answered = Promise.withResolvers<HostPresence | null>();
    const timer = setTimeout(() => {
      this.settle(requestId, null);
    }, this.options.timeoutMs);
    timer.unref();
    this.waiting.set(requestId, { resolve: answered.resolve, timer });
    this.options.send({ type: HOST_LOOK_PRESENCE, requestId });
    return answered.promise;
  }

  public seen({
    requestId,
    presence,
  }: Pick<PresenceSeenMessage, "requestId" | "presence">): void {
    this.settle(requestId, presence);
  }

  public parentLost(): void {
    this.isLost = true;
    for (const requestId of this.waiting.keys()) {
      this.settle(requestId, null);
    }
  }

  private settle(requestId: string, presence: HostPresence | null): void {
    const look = this.waiting.get(requestId) ?? null;
    if (look === null) {
      return;
    }
    clearTimeout(look.timer);
    this.waiting.delete(requestId);
    look.resolve(presence);
  }
}
