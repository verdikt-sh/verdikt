import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import { RESTORE_TOLD_FOR_MS } from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";
import type {
  SyncProgress,
  SyncRestored,
  SyncUpload,
  UnsentElsewhere,
} from "@repo/core/modules/sync/domain/sync-status/sync-status.types";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncUnsentListService } from "@repo/core/modules/sync/services/sync-unsent-list/sync-unsent-list.service";

const NOTHING_SENT = { sent: 0, total: 0 };

@Injectable()
export class SyncProgressService {
  public constructor(
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly outboxes: SyncOutboxesService,
    private readonly pokes: SyncPokeService,
    private readonly unsent: SyncUnsentListService,
    private readonly clock: ClockService,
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
        restored: null,
      };
    }
    const { writer } = attached;
    const { unsent, waiting, pending } = await this.unsent.counts(writer);
    return {
      upload:
        attached.resend === null
          ? this.uploadOf(attached)
          : await this.resendOf(attached),
      waiting,
      pending: pending || attached.owesResend,
      behind: this.pokes.behind(attached.orgId, attached.cursor),
      live: this.pokes.hears(attached.orgId),
      lastSyncedAt: attached.lastSyncedAt?.toISOString() ?? null,
      unsent,
      unsentElsewhere,
      restored: this.restoredOf(attached),
    };
  }

  private uploadOf({
    stage,
    upload,
  }: SyncOrganisationAggregate): SyncUpload | null {
    return stage === "live"
      ? null
      : {
          again: false,
          tasks: upload?.tasks ?? NOTHING_SENT,
          documents: upload?.documents ?? NOTHING_SENT,
        };
  }

  private async resendOf({
    resend,
    writer,
  }: SyncOrganisationAggregate): Promise<SyncUpload> {
    if (resend?.phase !== "sending") {
      return { again: true, tasks: NOTHING_SENT, documents: NOTHING_SENT };
    }
    const { total } = resend;
    const left = await this.outboxes.waitingToResend(writer);
    return {
      again: true,
      tasks: {
        sent: Math.max(0, total.tasks - left.tasks),
        total: total.tasks,
      },
      documents: {
        sent: Math.max(0, total.documents - left.documents),
        total: total.documents,
      },
    };
  }

  private restoredOf({
    orgId,
    resend,
    resends: { endedAt },
  }: SyncOrganisationAggregate): SyncRestored | null {
    const now = this.clock.now().getTime();
    return resend !== null ||
      endedAt === null ||
      now - endedAt.getTime() > RESTORE_TOLD_FOR_MS
      ? null
      : { orgId, at: endedAt.toISOString() };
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
