import { Inject, Injectable } from "@nestjs/common";
import { writerOf } from "@repo/core/libs/sync/sync-outbox";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { SyncProgress } from "@repo/core/modules/sync/domain/sync-status/sync-status.types";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";

const NOTHING_SENT = { sent: 0, total: 0 };

@Injectable()
export class SyncProgressService {
  public constructor(
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly outboxes: SyncOutboxesService,
    private readonly pokes: SyncPokeService,
  ) {}

  public async progress(orgId: string | null): Promise<SyncProgress> {
    const attached =
      orgId === null ? null : await this.organisations.findAttachedTo(orgId);
    if (attached === null) {
      return {
        upload: null,
        waiting: 0,
        pending: false,
        behind: true,
        lastSyncedAt: null,
      };
    }
    const writer = writerOf(attached);
    return {
      upload:
        attached.stage === "live"
          ? null
          : {
              tasks: attached.upload?.tasks ?? NOTHING_SENT,
              documents: attached.upload?.documents ?? NOTHING_SENT,
            },
      waiting: await this.outboxes.waiting(writer),
      pending: await this.outboxes.pending(writer),
      behind: this.pokes.behind(attached.orgId, attached.cursor),
      lastSyncedAt: attached.lastSyncedAt?.toISOString() ?? null,
    };
  }
}
