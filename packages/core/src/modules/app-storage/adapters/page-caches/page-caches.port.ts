import type { PageCache } from "@repo/core/modules/app-storage/domain/app-storage/page-caches.catalog";

export interface PageCachesPort {
  clear(cache: PageCache): Promise<boolean>;
}

export const PAGE_CACHES_PORT = Symbol("PAGE_CACHES_PORT");
