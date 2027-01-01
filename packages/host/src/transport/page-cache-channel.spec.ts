import {
  type ClearPageCacheMessage,
  HOST_CLEAR_PAGE_CACHE,
} from "@repo/host/host-protocol";
import { PageCacheChannel } from "@repo/host/transport/page-cache-channel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("PageCacheChannel", () => {
  let sent: ClearPageCacheMessage[];
  let channel: PageCacheChannel;

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
    channel = new PageCacheChannel({
      send: (message) => {
        sent.push(message);
      },
      timeoutMs: 1000,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function answer(index: number, isCleared: boolean): void {
    channel.cleared({ requestId: sent[index]?.requestId ?? "", isCleared });
  }

  it("asks the parent to clear each cache, and says what it answers", async () => {
    const files = channel.clear("files");
    const shaders = channel.clear("shaders");

    expect(sent.map(({ type, cache }) => ({ type, cache }))).toEqual([
      { type: HOST_CLEAR_PAGE_CACHE, cache: "files" },
      { type: HOST_CLEAR_PAGE_CACHE, cache: "shaders" },
    ]);
    answer(1, false);
    answer(0, true);

    await expect(files).resolves.toBe(true);
    await expect(shaders).resolves.toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("says nothing was cleared once its time is up", async () => {
    const cleared = channel.clear("code");

    await vi.advanceTimersByTimeAsync(1000);

    await expect(cleared).resolves.toBe(false);
  });

  it("clears nothing once the parent is lost", async () => {
    const waiting = channel.clear("code");

    channel.parentLost();

    await expect(waiting).resolves.toBe(false);
    await expect(channel.clear("files")).resolves.toBe(false);
    expect(sent).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
