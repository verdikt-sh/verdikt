import type { BlobStoreKind } from "@repo/core/modules/config/config.config";
import type { CoreConfigService } from "@repo/core/modules/config/config.service";

import type { BlobStorePort } from "~/blob-store/adapters/blob-store/blob-store.port";

export interface BlobStoreEntry {
  placeIn: (config: CoreConfigService) => string;
  open: (place: string) => Promise<BlobStorePort>;
}

export const BLOB_STORES: Record<BlobStoreKind, BlobStoreEntry> = {
  disk: {
    placeIn: (config) => config.getBlobDir(),
    open: async (root) => {
      const { DiskBlobStoreAdapter } =
        await import("~/blob-store/adapters/blob-store/disk-blob-store.adapter");
      return new DiskBlobStoreAdapter({ root });
    },
  },
  gcs: {
    placeIn: (config) => config.getGcsBucket(),
    open: async (bucket) => {
      const { GcsBlobStoreAdapter } =
        await import("~/blob-store/adapters/blob-store/gcs-blob-store.adapter");
      return new GcsBlobStoreAdapter({ bucket });
    },
  },
};

export function isBlobStoreKind(kind: string): kind is BlobStoreKind {
  return Object.hasOwn(BLOB_STORES, kind);
}
