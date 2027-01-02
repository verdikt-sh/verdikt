import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { BlobStoreModule } from "~/blob-store/blob-store.module";
import { SetStorageLimitCommandHandler } from "~/storage/commands/set-storage-limit/set-storage-limit.command-handler";
import { SetStoragePolicyCommandHandler } from "~/storage/commands/set-storage-policy/set-storage-policy.command-handler";
import { UndoStoragePolicyCommandHandler } from "~/storage/commands/undo-storage-policy/undo-storage-policy.command-handler";
import { StorageAlertRepository } from "~/storage/database/storage-alert.repository";
import { STORAGE_ALERT_REPOSITORY } from "~/storage/database/storage-alert.repository.port";
import { StorageHoldRepository } from "~/storage/database/storage-hold.repository";
import { STORAGE_HOLD_REPOSITORY } from "~/storage/database/storage-hold.repository.port";
import { StorageLimitRepository } from "~/storage/database/storage-limit.repository";
import { STORAGE_LIMIT_REPOSITORY } from "~/storage/database/storage-limit.repository.port";
import { StoragePolicyRepository } from "~/storage/database/storage-policy.repository";
import { STORAGE_POLICY_REPOSITORY } from "~/storage/database/storage-policy.repository.port";
import { StorageSnapshotRepository } from "~/storage/database/storage-snapshot.repository";
import { STORAGE_SNAPSHOT_REPOSITORY } from "~/storage/database/storage-snapshot.repository.port";
import { STORAGE_DB } from "~/storage/database/storage.tables";
import { StorageBreakdownDomainService } from "~/storage/domain/services/storage-breakdown/storage-breakdown.domain-service";
import { StorageLimitChangedEventHandler } from "~/storage/events/storage-limit-changed.event-handler";
import { StoragePolicyChangedEventHandler } from "~/storage/events/storage-policy-changed.event-handler";
import { GetStorageBreakdownQueryHandler } from "~/storage/queries/get-storage-breakdown/get-storage-breakdown.query-handler";
import { GetStoragePoliciesQueryHandler } from "~/storage/queries/get-storage-policies/get-storage-policies.query-handler";
import { GetStorageStatusQueryHandler } from "~/storage/queries/get-storage-status/get-storage-status.query-handler";
import { GetStorageQueryHandler } from "~/storage/queries/get-storage/get-storage.query-handler";
import { PreviewStorageLimitQueryHandler } from "~/storage/queries/preview-storage-limit/preview-storage-limit.query-handler";
import { PreviewStoragePolicyQueryHandler } from "~/storage/queries/preview-storage-policy/preview-storage-policy.query-handler";
import { StorageAlertService } from "~/storage/storage-alert.service";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StoragePruningService } from "~/storage/storage-pruning.service";
import { StorageTickService } from "~/storage/storage-tick.service";
import { StorageTotalService } from "~/storage/storage-total.service";
import { StorageService } from "~/storage/storage.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";
import { StoredMembersService } from "~/storage/stored-members.service";
import { StoredTasksService } from "~/storage/stored-tasks.service";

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
    { provide: STORAGE_LIMIT_REPOSITORY, useClass: StorageLimitRepository },
    { provide: STORAGE_HOLD_REPOSITORY, useClass: StorageHoldRepository },
    StoredKindsService,
    StoredMembersService,
    StoredTasksService,
    StorageHoldService,
    StorageTotalService,
    StorageBreakdownDomainService,
    StoragePruningService,
    StorageAlertService,
    StorageTickService,
    StorageService,
    GetStorageQueryHandler,
    GetStorageStatusQueryHandler,
    PreviewStoragePolicyQueryHandler,
    PreviewStorageLimitQueryHandler,
    GetStoragePoliciesQueryHandler,
    GetStorageBreakdownQueryHandler,
    SetStoragePolicyCommandHandler,
    UndoStoragePolicyCommandHandler,
    SetStorageLimitCommandHandler,
    StorageLimitChangedEventHandler,
    StoragePolicyChangedEventHandler,
  ],
  exports: [StorageService],
})
export class StorageModule {}
