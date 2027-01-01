import { Injectable } from "@nestjs/common";
import type { DataPathName } from "@repo/core/libs/paths/data-path";
import {
  PAGE_CACHES,
  type PageCache,
} from "@repo/core/modules/app-storage/domain/app-storage/page-caches.catalog";

interface PageCacheFolder {
  cache: PageCache | null;
  emptyBytes: number;
}

export interface PageCacheItem {
  id: string;
  name: string;
  bytes: number;
  writtenAt: number | null;
  isHeldOpen: boolean;
}

export interface SizedFolder {
  name: string;
  bytes: number;
  writtenAt: number | null;
}

const EMPTY_FILES_BYTES = 16 * 1024;

const EMPTY_SHADERS_BYTES = 292 * 1024;

const FOLDERS = new Map<string, PageCacheFolder>(
  Object.entries({
    Cache: { cache: "files", emptyBytes: EMPTY_FILES_BYTES },
    "Code Cache": { cache: "code", emptyBytes: EMPTY_FILES_BYTES },
    GPUCache: { cache: "shaders", emptyBytes: EMPTY_SHADERS_BYTES },
    DawnWebGPUCache: { cache: "shaders", emptyBytes: EMPTY_SHADERS_BYTES },
    DawnGraphiteCache: { cache: "shaders", emptyBytes: EMPTY_SHADERS_BYTES },
    GraphiteDawnCache: { cache: null, emptyBytes: 0 },
    GPUPersistentCache: { cache: null, emptyBytes: 0 },
  } satisfies Partial<Record<DataPathName, PageCacheFolder>>),
);

const ITEMS: Record<PageCache, { id: string; name: string }> = {
  files: { id: "page-files", name: "Files of the pages" },
  code: { id: "page-code", name: "Compiled code of the pages" },
  shaders: { id: "page-shaders", name: "Graphics of the pages" },
};

@Injectable()
export class PageCacheListingDomainService {
  public has(name: string): boolean {
    return FOLDERS.has(name);
  }

  public cacheOf(id: string): PageCache | null {
    return PAGE_CACHES.find((cache) => ITEMS[cache].id === id) ?? null;
  }

  public listed(folders: readonly SizedFolder[]): PageCacheItem[] {
    const items = new Map<PageCache, PageCacheItem>();
    const open: PageCacheItem = {
      id: "page-open",
      name: "In use while the app runs",
      bytes: 0,
      writtenAt: null,
      isHeldOpen: true,
    };
    for (const { name, bytes, writtenAt } of folders) {
      const { cache, emptyBytes } = FOLDERS.get(name) ?? {
        cache: null,
        emptyBytes: 0,
      };
      const clearable = cache === null ? 0 : Math.max(0, bytes - emptyBytes);
      open.bytes += bytes - clearable;
      if (cache !== null && clearable > 0) {
        const item = items.get(cache) ?? {
          ...ITEMS[cache],
          bytes: 0,
          writtenAt: null,
          isHeldOpen: false,
        };
        item.bytes += clearable;
        item.writtenAt = Math.max(item.writtenAt ?? 0, writtenAt ?? 0) || null;
        items.set(cache, item);
      }
    }
    return [...items.values(), ...(open.bytes > 0 ? [open] : [])];
  }
}
