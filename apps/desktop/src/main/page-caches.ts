import {
  type ClearPageCacheMessage,
  HOST_PAGE_CACHE_CLEARED,
  type HostPageCache,
} from "@repo/host/host-protocol";
import type { Logger } from "@repo/logging/logger";
import type { Session } from "electron";

import type { HostSupervisor } from "./host-supervisor.js";

export type PageCachesOptions = {
  session: () => Pick<
    Session,
    "clearCache" | "clearCodeCaches" | "clearStorageData"
  >;
  logger: Pick<Logger, "warn">;
};

export class PageCaches {
  public constructor(private readonly options: PageCachesOptions) {}

  public listen(
    host: Pick<HostSupervisor, "onClearPageCache" | "pageCacheCleared">,
  ): void {
    host.onClearPageCache((message) => {
      void this.clear(message).then((isCleared) => {
        host.pageCacheCleared({
          type: HOST_PAGE_CACHE_CLEARED,
          requestId: message.requestId,
          isCleared,
        });
      });
    });
  }

  private async clear({ cache }: ClearPageCacheMessage): Promise<boolean> {
    try {
      await this.clearOne(cache);
      return true;
    } catch (error) {
      this.options.logger.warn("a cache of the pages could not be cleared", {
        cache,
        err: error,
      });
      return false;
    }
  }

  private clearOne(cache: HostPageCache): Promise<void> {
    const session = this.options.session();
    switch (cache) {
      case "files":
        return session.clearCache();
      case "code":
        return session.clearCodeCaches({});
      case "shaders":
        return session.clearStorageData({ storages: ["shadercache"] });
      default:
        return cache satisfies never;
    }
  }
}
