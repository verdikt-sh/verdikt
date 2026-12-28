import { Inject, Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { DatabaseService } from "@repo/core/modules/database/database.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { AccountsService } from "~/accounts/accounts.service";
import { AuthService } from "~/auth/auth.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { DatabaseReachService } from "~/startup/database-reach.service";
import {
  SERVER_DATABASE,
  type ServerDatabasePort,
} from "~/startup/database/server-database.port";
import { StorageService } from "~/storage/storage.service";
import { SyncService } from "~/sync/sync.service";

@Injectable()
export class StartupService implements OnApplicationShutdown {
  private complete = false;

  readonly #shutdown = new AbortController();

  public constructor(
    private readonly database: DatabaseService,
    @Inject(SERVER_DATABASE)
    private readonly serverDatabase: ServerDatabasePort,
    private readonly auth: AuthService,
    private readonly accounts: AccountsService,
    private readonly sync: SyncService,
    private readonly blobStore: BlobStoreService,
    private readonly storage: StorageService,
    private readonly logger: LoggingService,
    private readonly databaseReach: DatabaseReachService,
  ) {}

  public async run(): Promise<void> {
    try {
      await this.databaseReach.reach({
        probe: () => this.serverDatabase.reach(),
        signal: this.#shutdown.signal,
      });
      await this.database.migrate();
      await this.sync.ensureEpochOpen();
      await this.blobStore.ensureWritable();
      await this.auth.start();
      await this.accounts.ensureOrganization();
      await this.sync.ensureEpochOpen();
      await this.storage.start();
      await this.sync.startPoke();
      await this.warnAboutDatabase();
      await this.accounts.ensureFirstAdminLink();
    } catch (error) {
      if (this.#shutdown.signal.aborted) {
        return;
      }
      this.logger.error("server startup failed", { err: error });
      throw error;
    }
    this.complete = true;
    this.logger.info("server ready");
  }

  public onApplicationShutdown(): void {
    this.#shutdown.abort();
  }

  public isComplete(): boolean {
    return this.complete;
  }

  private async warnAboutDatabase(): Promise<void> {
    const warning = await this.serverDatabase.warning();
    if (warning !== null) {
      this.logger.warn(warning);
    }
  }
}
