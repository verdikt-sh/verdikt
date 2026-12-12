import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { BLOB_STORE_PORT } from "~/documents/adapters/blob-store/blob-store.port";
import { DiskBlobStoreAdapter } from "~/documents/adapters/blob-store/disk-blob-store.adapter";
import { SetStoragePolicyCommandHandler } from "~/storage/commands/set-storage-policy/set-storage-policy.command-handler";
import { StorageAlertRepository } from "~/storage/database/storage-alert.repository";
import { StoragePolicyRepository } from "~/storage/database/storage-policy.repository";
import { StorageSnapshotRepository } from "~/storage/database/storage-snapshot.repository";
import { STORAGE_DB } from "~/storage/database/storage.tables";
import { StoragePolicyChangedEventHandler } from "~/storage/events/storage-policy-changed.event-handler";
import { GetStorageStatusQueryHandler } from "~/storage/queries/get-storage-status/get-storage-status.query-handler";
import { GetStorageQueryHandler } from "~/storage/queries/get-storage/get-storage.query-handler";
import { PreviewStoragePolicyQueryHandler } from "~/storage/queries/preview-storage-policy/preview-storage-policy.query-handler";
import { StorageAlertService } from "~/storage/storage-alert.service";
import { StoragePruningService } from "~/storage/storage-pruning.service";
import { StorageTickService } from "~/storage/storage-tick.service";
import { StorageService } from "~/storage/storage.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";

@Module({
  imports: [AccountsModule],
  providers: [
    CoreDatabaseModule.provideTables(STORAGE_DB),
    StoragePolicyRepository,
    StorageSnapshotRepository,
    StorageAlertRepository,
    StoredKindsService,
    StoragePruningService,
    StorageAlertService,
    StorageTickService,
    StorageService,
    GetStorageQueryHandler,
    GetStorageStatusQueryHandler,
    PreviewStoragePolicyQueryHandler,
    SetStoragePolicyCommandHandler,
    StoragePolicyChangedEventHandler,
    {
      provide: DiskBlobStoreAdapter,
      useFactory: (config: CoreConfigService) =>
        new DiskBlobStoreAdapter({ root: config.getBlobDir() }),
      inject: [CoreConfigService],
    },
    { provide: BLOB_STORE_PORT, useExisting: DiskBlobStoreAdapter },
  ],
  exports: [StorageService],
})
export class StorageModule {}
