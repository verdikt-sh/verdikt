import {
  type ClearPageCacheMessage,
  HOST_CLEAR_PAGE_CACHE,
  HOST_PAGE_CACHE_CLEARED,
  type PageCacheClearedMessage,
} from "@repo/host/host-protocol";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PageCaches } from "./page-caches.js";

describe("PageCaches", () => {
  const session = {
    clearCache: vi.fn<() => Promise<void>>(),
    clearCodeCaches: vi.fn<(options: object) => Promise<void>>(),
    clearStorageData: vi.fn<(options?: object) => Promise<void>>(),
  };
  const warn = vi.fn<(message: string) => void>();
  let ask: (message: ClearPageCacheMessage) => void;
  let answers: PageCacheClearedMessage[];

  beforeEach(() => {
    vi.resetAllMocks();
    answers = [];
    new PageCaches({ session: () => session, logger: { warn } }).listen({
      onClearPageCache: (listener) => {
        ask = listener;
      },
      pageCacheCleared: (message) => {
        answers.push(message);
      },
    });
  });

  async function answerTo(
    cache: ClearPageCacheMessage["cache"],
  ): Promise<boolean | undefined> {
    ask({ type: HOST_CLEAR_PAGE_CACHE, requestId: cache, cache });
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    expect(answers[0]).toMatchObject({
      type: HOST_PAGE_CACHE_CLEARED,
      requestId: cache,
    });
    return answers[0]?.isCleared;
  }

  it("clears the files of the pages, and nothing else", async () => {
    await expect(answerTo("files")).resolves.toBe(true);

    expect(session.clearCache).toHaveBeenCalledOnce();
    expect(session.clearCodeCaches).not.toHaveBeenCalled();
    expect(session.clearStorageData).not.toHaveBeenCalled();
  });

  it("clears the compiled code of the pages", async () => {
    await expect(answerTo("code")).resolves.toBe(true);

    expect(session.clearCodeCaches).toHaveBeenCalledExactlyOnceWith({});
  });

  it("clears the shaders alone, never what the pages store", async () => {
    await expect(answerTo("shaders")).resolves.toBe(true);

    expect(session.clearStorageData).toHaveBeenCalledExactlyOnceWith({
      storages: ["shadercache"],
    });
  });

  it("says nothing was cleared when the browser refuses, and logs it", async () => {
    session.clearCache.mockRejectedValue(new Error("busy"));

    await expect(answerTo("files")).resolves.toBe(false);

    expect(warn).toHaveBeenCalledOnce();
  });
});
