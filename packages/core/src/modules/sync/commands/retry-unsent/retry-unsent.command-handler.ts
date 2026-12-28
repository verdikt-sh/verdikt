import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { RetryUnsentCommand } from "@repo/core/modules/sync/commands/retry-unsent/retry-unsent.command";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncRunnersService } from "@repo/core/modules/sync/services/sync-runners/sync-runners.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";

@CommandHandler(RetryUnsentCommand)
@Injectable()
export class RetryUnsentCommandHandler implements ICommandHandler<RetryUnsentCommand> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly unsent: SyncUnsentService,
    private readonly retries: SyncRetryService,
    private readonly runners: SyncRunnersService,
    private readonly sync: SyncSessionService,
    private readonly server: ServerService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async execute({
    props: { orgId, ids },
  }: RetryUnsentCommand): Promise<void> {
    const organisation = await this.organisations.findAttachedTo(orgId);
    if (organisation === null) {
      return;
    }
    await this.unsent.retry(organisation.writer, ids);
    this.retries.reset(orgId);
    if (await this.sync.reachable(orgId)) {
      void this.runners.wake(orgId);
      return;
    }
    this.server.check(orgId).catch((error: unknown) => {
      this.logger.warn("the server could not be checked", { err: error });
    });
  }
}
