import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { WakeSyncCommand } from "@repo/core/modules/sync/commands/wake-sync/wake-sync.command";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";

@CommandHandler(WakeSyncCommand)
@Injectable()
export class WakeSyncCommandHandler implements ICommandHandler<WakeSyncCommand> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly sync: SyncSessionService,
    private readonly pokes: SyncPokeService,
    private readonly retries: SyncRetryService,
    private readonly unsent: SyncUnsentService,
    private readonly server: ServerService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async execute({ props }: WakeSyncCommand): Promise<void> {
    if (props.orgId === null) {
      this.server.renewReaches();
    }
    const organisations = await this.sync.organisations();
    const woken =
      props.orgId === null
        ? organisations
        : organisations.filter((orgId) => orgId === props.orgId);
    for (const orgId of woken) {
      this.pokes.close(orgId);
      this.retries.reset(orgId);
    }
    await this.unsent.retrySoon(woken);
    await Promise.all(woken.map((orgId) => this.check(orgId)));
  }

  private async check(orgId: string): Promise<void> {
    await this.server.checkOffer(orgId).catch((error: unknown) => {
      this.logger.warn("the server could not be checked after a wake", {
        err: error,
      });
    });
  }
}
