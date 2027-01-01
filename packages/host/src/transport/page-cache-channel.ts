import { randomUUID } from "node:crypto";

import type { PageCachesPort } from "@repo/core/modules/app-storage/adapters/page-caches/page-caches.port";
import {
  type ClearPageCacheMessage,
  HOST_CLEAR_PAGE_CACHE,
  type HostPageCache,
  type PageCacheClearedMessage,
} from "@repo/host/host-protocol";

export interface PageCacheChannelOptions {
  send: (message: ClearPageCacheMessage) => void;
  timeoutMs: number;
}

interface WaitingClear {
  resolve: (isCleared: boolean) => void;
  timer: NodeJS.Timeout;
}

export class PageCacheChannel implements PageCachesPort {
  private readonly waiting = new Map<string, WaitingClear>();
  private isLost = false;

  public constructor(private readonly options: PageCacheChannelOptions) {}

  public clear(cache: HostPageCache): Promise<boolean> {
    if (this.isLost) {
      return Promise.resolve(false);
    }
    const requestId = randomUUID();
    const answered = Promise.withResolvers<boolean>();
    const timer = setTimeout(() => {
      this.settle(requestId, false);
    }, this.options.timeoutMs);
    timer.unref();
    this.waiting.set(requestId, { resolve: answered.resolve, timer });
    this.options.send({ type: HOST_CLEAR_PAGE_CACHE, requestId, cache });
    return answered.promise;
  }

  public cleared({
    requestId,
    isCleared,
  }: Pick<PageCacheClearedMessage, "requestId" | "isCleared">): void {
    this.settle(requestId, isCleared);
  }

  public parentLost(): void {
    this.isLost = true;
    for (const requestId of this.waiting.keys()) {
      this.settle(requestId, false);
    }
  }

  private settle(requestId: string, isCleared: boolean): void {
    const clear = this.waiting.get(requestId) ?? null;
    if (clear === null) {
      return;
    }
    clearTimeout(clear.timer);
    this.waiting.delete(requestId);
    clear.resolve(isCleared);
  }
}
