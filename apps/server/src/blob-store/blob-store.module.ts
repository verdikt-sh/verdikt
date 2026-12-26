import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";

import { BLOB_STORE_PORT } from "~/blob-store/adapters/blob-store/blob-store.port";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { chosenBlobStore } from "~/blob-store/blob-stores";

@Module({
  providers: [
    {
      provide: BLOB_STORE_PORT,
      useFactory: (config: CoreConfigService) =>
        chosenBlobStore((name) => config.findSetting(name)).open(),
      inject: [CoreConfigService],
    },
    BlobStoreService,
  ],
  exports: [BlobStoreService],
})
export class BlobStoreModule {}
