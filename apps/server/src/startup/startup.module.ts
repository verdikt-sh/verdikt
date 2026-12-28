import { Global, Module } from "@nestjs/common";

import { AccountsModule } from "~/accounts/accounts.module";
import { AuthModule } from "~/auth/auth.module";
import { BlobStoreModule } from "~/blob-store/blob-store.module";
import { DatabaseReachService } from "~/startup/database-reach.service";
import { PostgresServerDatabaseAdapter } from "~/startup/database/postgres-server-database.adapter";
import { SERVER_DATABASE } from "~/startup/database/server-database.port";
import { StartupService } from "~/startup/startup.service";
import { StorageModule } from "~/storage/storage.module";
import { SyncModule } from "~/sync/sync.module";

@Global()
@Module({
  imports: [
    AuthModule,
    AccountsModule,
    SyncModule,
    BlobStoreModule,
    StorageModule,
  ],
  providers: [
    { provide: SERVER_DATABASE, useClass: PostgresServerDatabaseAdapter },
    StartupService,
    DatabaseReachService,
  ],
  exports: [StartupService],
})
export class StartupModule {}
