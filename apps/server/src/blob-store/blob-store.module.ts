import { Module } from "@nestjs/common";
import type { BlobStoreKind } from "@repo/core/modules/config/config.config";
import { CoreConfigService } from "@repo/core/modules/config/config.service";

import {
  BLOB_STORE_PORT,
  type BlobStorePort,
} from "~/blob-store/adapters/blob-store/blob-store.port";
import { BlobStoreService } from "~/blob-store/blob-store.service";

type BlobStoreFactory = (config: CoreConfigService) => Promise<BlobStorePort>;

const BLOB_STORES: Record<BlobStoreKind, BlobStoreFactory> = {
  disk: async (config) => {
    const { DiskBlobStoreAdapter } =
      await import("~/blob-store/adapters/blob-store/disk-blob-store.adapter");
    return new DiskBlobStoreAdapter({ root: config.getBlobDir() });
  },
  gcs: async (config) => {
    const { GcsBlobStoreAdapter } =
      await import("~/blob-store/adapters/blob-store/gcs-blob-store.adapter");
    return new GcsBlobStoreAdapter({ bucket: config.getGcsBucket() });
  },
};

@Module({
  providers: [
    {
      provide: BLOB_STORE_PORT,
      useFactory: (config: CoreConfigService) =>
        BLOB_STORES[config.getBlobStore()](config),
      inject: [CoreConfigService],
    },
    BlobStoreService,
  ],
  exports: [BlobStoreService],
})
export class BlobStoreModule {}
