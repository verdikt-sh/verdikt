import { Inject, Injectable } from "@nestjs/common";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import type {
  SyncProgress,
  UnsentElsewhere,
} from "@repo/core/modules/sync/domain/sync-status/sync-status.types";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncUnsentListService } from "@repo/core/modules/sync/services/sync-unsent-list/sync-unsent-list.service";

const NOTHING_SENT = { sent: 0, total: 0 };

@Injectable()
export class SyncProgressService {
  public constructor(
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly pokes: SyncPokeService,
    private readonly unsent: SyncUnsentListService,
  ) {}

  public async progress(orgId: string | null): Promise<SyncProgress> {
    const all = await this.organisations.findAttached();
    const attached = all.find((each) => each.orgId === orgId) ?? null;
    const unsentElsewhere = await this.elsewhere(
      all.filter((each) => each !== attached),
    );
    if (attached === null) {
      return {
        upload: null,
        waiting: 0,
        pending: false,
        behind: true,
        live: true,
        lastSyncedAt: null,
        unsent: this.unsent.none(),
        unsentElsewhere,
      };
    }
    const { writer } = attached;
    const { unsent, waiting, pending } = await this.unsent.counts(writer);
    return {
      upload:
        attached.stage === "live"
          ? null
          : {
              tasks: attached.upload?.tasks ?? NOTHING_SENT,
              documents: attached.upload?.documents ?? NOTHING_SENT,
            },
      waiting,
      pending,
      behind: this.pokes.behind(attached.orgId, attached.cursor),
      live: this.pokes.hears(attached.orgId),
      lastSyncedAt: attached.lastSyncedAt?.toISOString() ?? null,
      unsent,
      unsentElsewhere,
    };
  }

  private async elsewhere(
    organisations: readonly SyncOrganisationAggregate[],
  ): Promise<UnsentElsewhere[]> {
    const counted = await Promise.all(
      organisations.map(async ({ orgId, writer }) => ({
        orgId,
        count: await this.unsent.failuresOf(writer),
      })),
    );
    return counted.filter(({ count }) => count > 0);
  }
}
