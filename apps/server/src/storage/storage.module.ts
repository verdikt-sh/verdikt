import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { BlobStoreModule } from "~/blob-store/blob-store.module";
import { SetStoragePolicyCommandHandler } from "~/storage/commands/set-storage-policy/set-storage-policy.command-handler";
import { StorageAlertRepository } from "~/storage/database/storage-alert.repository";
import { STORAGE_ALERT_REPOSITORY } from "~/storage/database/storage-alert.repository.port";
import { StoragePolicyRepository } from "~/storage/database/storage-policy.repository";
import { STORAGE_POLICY_REPOSITORY } from "~/storage/database/storage-policy.repository.port";
import { StorageSnapshotRepository } from "~/storage/database/storage-snapshot.repository";
import { STORAGE_SNAPSHOT_REPOSITORY } from "~/storage/database/storage-snapshot.repository.port";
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
  imports: [AccountsModule, BlobStoreModule],
  providers: [
    CoreDatabaseModule.provideTables(STORAGE_DB),
    { provide: STORAGE_POLICY_REPOSITORY, useClass: StoragePolicyRepository },
    {
      provide: STORAGE_SNAPSHOT_REPOSITORY,
      useClass: StorageSnapshotRepository,
    },
    { provide: STORAGE_ALERT_REPOSITORY, useClass: StorageAlertRepository },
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
  ],
  exports: [StorageService],
})
export class StorageModule {}
