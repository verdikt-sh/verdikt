import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  type HolderSource,
  ServerService,
} from "@repo/core/modules/server/server.service";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";

@Injectable()
export class SyncHolderService implements HolderSource, OnModuleInit {
  public constructor(
    private readonly server: ServerService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
  ) {}

  public onModuleInit(): void {
    this.server.answerHoldersWith(this);
  }

  public async holdersOf(orgId: string): Promise<readonly string[]> {
    const rows = await this.organisations.findOfOrganisation(orgId);
    return [
      ...new Set(
        rows.filter((row) => row.leavingAt === null).map((row) => row.owner),
      ),
    ];
  }
}
