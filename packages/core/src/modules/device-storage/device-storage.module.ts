import { type FactoryProvider, Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  CoreDatabaseModule,
  type DeviceTable,
} from "@repo/core/modules/database/database.module";
import { CommandStoredFilesAdapter } from "@repo/core/modules/device-storage/adapters/stored-files/command-stored-files.adapter";
import { InMemoryStoredFilesAdapter } from "@repo/core/modules/device-storage/adapters/stored-files/in-memory-stored-files.adapter";
import {
  STORED_FILES_PORT,
  type StoredFilesPort,
} from "@repo/core/modules/device-storage/adapters/stored-files/stored-files.port";
import { BringBackItemsCommandHandler } from "@repo/core/modules/device-storage/commands/bring-back-items/bring-back-items.command-handler";
import { ChangeStorageChoicesCommandHandler } from "@repo/core/modules/device-storage/commands/change-storage-choices/change-storage-choices.command-handler";
import { ClearCachesCommandHandler } from "@repo/core/modules/device-storage/commands/clear-caches/clear-caches.command-handler";
import { FreeUpSpaceCommandHandler } from "@repo/core/modules/device-storage/commands/free-up-space/free-up-space.command-handler";
import { MeasureStorageCommandHandler } from "@repo/core/modules/device-storage/commands/measure-storage/measure-storage.command-handler";
import { RemoveStoredItemsCommandHandler } from "@repo/core/modules/device-storage/commands/remove-stored-items/remove-stored-items.command-handler";
import { SetSendRuleCommandHandler } from "@repo/core/modules/device-storage/commands/set-send-rule/set-send-rule.command-handler";
import { UndoRemovalCommandHandler } from "@repo/core/modules/device-storage/commands/undo-removal/undo-removal.command-handler";
import {
  DATABASE_ROOM,
  DEVICE_STORAGE_DB,
} from "@repo/core/modules/device-storage/database/device-storage.tables";
import { PendingRemovalRepository } from "@repo/core/modules/device-storage/database/pending-removal/pending-removal.repository";
import { PENDING_REMOVAL_REPOSITORY } from "@repo/core/modules/device-storage/database/pending-removal/pending-removal.repository.port";
import { SendRulesRepository } from "@repo/core/modules/device-storage/database/send-rules/send-rules.repository";
import { SEND_RULES_REPOSITORY } from "@repo/core/modules/device-storage/database/send-rules/send-rules.repository.port";
import { SendingStateRepository } from "@repo/core/modules/device-storage/database/sending-state/sending-state.repository";
import { SENDING_STATE_REPOSITORY } from "@repo/core/modules/device-storage/database/sending-state/sending-state.repository.port";
import { StorageMeasureRepository } from "@repo/core/modules/device-storage/database/storage-measure/storage-measure.repository";
import { STORAGE_MEASURE_REPOSITORY } from "@repo/core/modules/device-storage/database/storage-measure/storage-measure.repository.port";
import {
  type DeviceKind,
  DeviceStorageService,
} from "@repo/core/modules/device-storage/device-storage.service";
import { ItemListingDomainService } from "@repo/core/modules/device-storage/domain/services/item-listing/item-listing.domain-service";
import { KeepRuleDomainService } from "@repo/core/modules/device-storage/domain/services/keep-rule/keep-rule.domain-service";
import { RemovalGuardDomainService } from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import { RemovalUndoDomainService } from "@repo/core/modules/device-storage/domain/services/removal-undo/removal-undo.domain-service";
import { RulePatternDomainService } from "@repo/core/modules/device-storage/domain/services/rule-pattern/rule-pattern.domain-service";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import { GetSendCoverageQueryHandler } from "@repo/core/modules/device-storage/queries/get-send-coverage/get-send-coverage.query-handler";
import { GetSendRulesQueryHandler } from "@repo/core/modules/device-storage/queries/get-send-rules/get-send-rules.query-handler";
import { GetStorageChoicesQueryHandler } from "@repo/core/modules/device-storage/queries/get-storage-choices/get-storage-choices.query-handler";
import { GetStorageOverviewQueryHandler } from "@repo/core/modules/device-storage/queries/get-storage-overview/get-storage-overview.query-handler";
import { ListFreeUpGroupsQueryHandler } from "@repo/core/modules/device-storage/queries/list-free-up-groups/list-free-up-groups.query-handler";
import { ListMoveStatusesQueryHandler } from "@repo/core/modules/device-storage/queries/list-move-statuses/list-move-statuses.query-handler";
import { ListOnlyThereQueryHandler } from "@repo/core/modules/device-storage/queries/list-only-there/list-only-there.query-handler";
import { ListPendingRemovalsQueryHandler } from "@repo/core/modules/device-storage/queries/list-pending-removals/list-pending-removals.query-handler";
import { ListStoredItemsQueryHandler } from "@repo/core/modules/device-storage/queries/list-stored-items/list-stored-items.query-handler";
import { PreviewCustomRulesQueryHandler } from "@repo/core/modules/device-storage/queries/preview-custom-rules/preview-custom-rules.query-handler";
import { PreviewKeepRuleQueryHandler } from "@repo/core/modules/device-storage/queries/preview-keep-rule/preview-keep-rule.query-handler";
import { CustomRulesService } from "@repo/core/modules/device-storage/services/custom-rules/custom-rules.service";
import { DocumentSendingService } from "@repo/core/modules/device-storage/services/document-sending/document-sending.service";
import { FreeUpService } from "@repo/core/modules/device-storage/services/free-up/free-up.service";
import { HeldSendingService } from "@repo/core/modules/device-storage/services/held-sending/held-sending.service";
import { ItemRemovalService } from "@repo/core/modules/device-storage/services/item-removal/item-removal.service";
import { KeptTablesService } from "@repo/core/modules/device-storage/services/kept-tables/kept-tables.service";
import { LastMeasuresService } from "@repo/core/modules/device-storage/services/last-measures/last-measures.service";
import { LatestEventsService } from "@repo/core/modules/device-storage/services/latest-events/latest-events.service";
import { ListedKindsService } from "@repo/core/modules/device-storage/services/listed-kinds/listed-kinds.service";
import { LoadDaysService } from "@repo/core/modules/device-storage/services/load-days/load-days.service";
import { PendingRemovalsService } from "@repo/core/modules/device-storage/services/pending-removals/pending-removals.service";
import { RemovalHoldsService } from "@repo/core/modules/device-storage/services/removal-holds/removal-holds.service";
import { RemovalWaitService } from "@repo/core/modules/device-storage/services/removal-wait/removal-wait.service";
import { RuleMatchesService } from "@repo/core/modules/device-storage/services/rule-matches/rule-matches.service";
import { SendRulesService } from "@repo/core/modules/device-storage/services/send-rules/send-rules.service";
import { SendingStateService } from "@repo/core/modules/device-storage/services/sending-state/sending-state.service";
import { SendingService } from "@repo/core/modules/device-storage/services/sending/sending.service";
import { StorageChangesService } from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StorageLimitService } from "@repo/core/modules/device-storage/services/storage-limit/storage-limit.service";
import { StorageMovesService } from "@repo/core/modules/device-storage/services/storage-moves/storage-moves.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";
import { StorageUpkeepService } from "@repo/core/modules/device-storage/services/storage-upkeep/storage-upkeep.service";
import { StoredItemsService } from "@repo/core/modules/device-storage/services/stored-items/stored-items.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";
import { StoredTasksService } from "@repo/core/modules/device-storage/services/stored-tasks/stored-tasks.service";
import { TaskStorageSourceService } from "@repo/core/modules/device-storage/services/task-storage-source/task-storage-source.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { ProcessService } from "@repo/core/modules/process/process.service";

@Module({
  imports: [CorePreferenceModule],
  providers: [
    CoreDatabaseModule.provideTables(DEVICE_STORAGE_DB),
    CoreDatabaseModule.provideReader(),
    CoreDatabaseModule.provideRoom(DATABASE_ROOM),
    { provide: SEND_RULES_REPOSITORY, useClass: SendRulesRepository },
    {
      provide: PENDING_REMOVAL_REPOSITORY,
      useClass: PendingRemovalRepository,
    },
    { provide: SENDING_STATE_REPOSITORY, useClass: SendingStateRepository },
    { provide: STORAGE_MEASURE_REPOSITORY, useClass: StorageMeasureRepository },
    {
      provide: STORED_FILES_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService | undefined,
      ): StoredFilesPort => {
        if (config.getAdapterMode() === "fake") {
          return new InMemoryStoredFilesAdapter();
        }
        if (processes === undefined) {
          throw new Error("Measuring stored files runs commands");
        }
        return new CommandStoredFilesAdapter(processes);
      },
      inject: [CoreConfigService, { token: ProcessService, optional: true }],
    },
    KeptTablesService,
    LastMeasuresService,
    ListedKindsService,
    StoredTasksService,
    ItemListingDomainService,
    KeepRuleDomainService,
    RemovalGuardDomainService,
    CustomRulesService,
    DocumentSendingService,
    FreeUpService,
    ItemRemovalService,
    LatestEventsService,
    LoadDaysService,
    RemovalHoldsService,
    RemovalUndoDomainService,
    RemovalWaitService,
    PendingRemovalsService,
    RuleMatchesService,
    StorageLimitService,
    StorageUpkeepService,
    TaskStorageSourceService,
    RulePatternDomainService,
    StorageChoicesDomainService,
    HeldSendingService,
    SendRulesService,
    SendingService,
    SendingStateService,
    StorageChangesService,
    StorageChoicesService,
    StorageMovesService,
    StorageOverviewService,
    StorageRemovalService,
    StoredItemsService,
    StoredKindsService,
    DeviceStorageService,
    GetStorageOverviewQueryHandler,
    ListStoredItemsQueryHandler,
    PreviewKeepRuleQueryHandler,
    PreviewCustomRulesQueryHandler,
    ListPendingRemovalsQueryHandler,
    ListFreeUpGroupsQueryHandler,
    ListMoveStatusesQueryHandler,
    ListOnlyThereQueryHandler,
    GetSendCoverageQueryHandler,
    ChangeStorageChoicesCommandHandler,
    UndoRemovalCommandHandler,
    FreeUpSpaceCommandHandler,
    RemoveStoredItemsCommandHandler,
    ClearCachesCommandHandler,
    MeasureStorageCommandHandler,
    BringBackItemsCommandHandler,
    SetSendRuleCommandHandler,
    GetStorageChoicesQueryHandler,
    GetSendRulesQueryHandler,
  ],
  exports: [DeviceStorageService],
})
export class CoreDeviceStorageModule {
  public static keepsTables(
    kind: DeviceKind,
    tables: readonly DeviceTable[],
  ): FactoryProvider {
    return {
      provide: Symbol(`TABLES_OF_${kind}`),
      useFactory: (storage: DeviceStorageService) => {
        storage.keepsTables(kind, tables);
        return kind;
      },
      inject: [DeviceStorageService],
    };
  }

  public static registersHistory(
    kind: DeviceKind,
    name: string,
  ): FactoryProvider {
    return {
      provide: Symbol(`HISTORY_OF_${kind}`),
      useFactory: (storage: DeviceStorageService) => {
        storage.registerHistory(kind, name);
        return kind;
      },
      inject: [DeviceStorageService],
    };
  }
}
