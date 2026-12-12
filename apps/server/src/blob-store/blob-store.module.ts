import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";

import { BLOB_STORE_PORT } from "~/blob-store/adapters/blob-store/blob-store.port";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { BLOB_STORES } from "~/blob-store/blob-stores";

@Module({
  providers: [
    {
      provide: BLOB_STORE_PORT,
      useFactory: (config: CoreConfigService) => {
        const store = BLOB_STORES[config.getBlobStore()];
        return store.open(store.placeIn(config));
      },
      inject: [CoreConfigService],
    },
    BlobStoreService,
  ],
  exports: [BlobStoreService],
})
export class BlobStoreModule {}
