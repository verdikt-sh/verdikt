import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { AccountsModule } from "~/accounts/accounts.module";
import { AuthModule } from "~/auth/auth.module";
import { DocumentsModule } from "~/documents/documents.module";
import { StorageModule } from "~/storage/storage.module";
import {
  CHANGE_FEED_LIFECYCLE,
  CHANGE_FEED_PORT,
} from "~/sync/adapters/change-feed/change-feed.port";
import { PostgresChangeFeedAdapter } from "~/sync/adapters/change-feed/postgres-change-feed.adapter";
import { PushMutationsCommandHandler } from "~/sync/commands/push-mutations/push-mutations.command-handler";
import { SharedContentRepository } from "~/sync/database/shared-content.repository";
import { StoredContentRepository } from "~/sync/database/stored-content.repository";
import { SyncEpochRepository } from "~/sync/database/sync-epoch.repository";
import { SYNC_EPOCH_REPOSITORY } from "~/sync/database/sync-epoch.repository.port";
import { SyncPruneRepository } from "~/sync/database/sync-prune.repository";
import { SyncRepository } from "~/sync/database/sync.repository";
import { SYNC_DB } from "~/sync/database/sync.tables";
import { DirectoryChangedEventHandler } from "~/sync/events/directory-changed.event-handler";
import { StorageChangedEventHandler } from "~/sync/events/storage-changed.event-handler";
import { PokeUpgradeMiddleware } from "~/sync/poke/poke-upgrade.middleware";
import { PokeGateway } from "~/sync/poke/poke.gateway";
import { PullChangesQueryHandler } from "~/sync/queries/pull-changes/pull-changes.query-handler";
import { DocumentBlobsService } from "~/sync/services/document-blobs.service";
import { SyncEpochService } from "~/sync/services/sync-epoch.service";
import { StoredContentService } from "~/sync/stored-content.service";
import { SyncService } from "~/sync/sync.service";

@Module({
  imports: [AccountsModule, AuthModule, DocumentsModule, StorageModule],
  providers: [
    CoreDatabaseModule.provideTables(SYNC_DB),
    SyncRepository,
    { provide: SYNC_EPOCH_REPOSITORY, useClass: SyncEpochRepository },
    SharedContentRepository,
    StoredContentRepository,
    SyncPruneRepository,
    DocumentBlobsService,
    StoredContentService,
    PushMutationsCommandHandler,
    PullChangesQueryHandler,
    DirectoryChangedEventHandler,
    StorageChangedEventHandler,
    {
      provide: PostgresChangeFeedAdapter,
      useFactory: (config: CoreConfigService, logger: LoggingService) =>
        new PostgresChangeFeedAdapter(
          { connectionString: config.getDatabaseUrl() },
          logger,
        ),
      inject: [CoreConfigService, LoggingService],
    },
    { provide: CHANGE_FEED_PORT, useExisting: PostgresChangeFeedAdapter },
    { provide: CHANGE_FEED_LIFECYCLE, useExisting: PostgresChangeFeedAdapter },
    PokeGateway,
    PokeUpgradeMiddleware,
    SyncService,
    SyncEpochService,
  ],
  exports: [SyncService, PokeUpgradeMiddleware],
})
export class SyncModule {}
