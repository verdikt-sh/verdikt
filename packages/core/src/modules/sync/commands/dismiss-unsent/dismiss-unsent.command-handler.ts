import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { DismissUnsentCommand } from "@repo/core/modules/sync/commands/dismiss-unsent/dismiss-unsent.command";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";

@CommandHandler(DismissUnsentCommand)
@Injectable()
export class DismissUnsentCommandHandler implements ICommandHandler<DismissUnsentCommand> {
  public constructor(
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly unsent: SyncUnsentService,
    private readonly statuses: SyncStatusService,
  ) {}

  public async execute({
    props: { orgId, id },
  }: DismissUnsentCommand): Promise<void> {
    const organisation = await this.organisations.findAttachedTo(orgId);
    if (organisation === null) {
      return;
    }
    await this.unsent.dismiss(organisation.writer, id);
    await this.statuses.show();
  }
}
