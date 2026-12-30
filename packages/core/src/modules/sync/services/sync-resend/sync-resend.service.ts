import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { ResendStartedEvent } from "@repo/core/modules/sync/domain/sync-organisation/resend-started.event";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import {
  afterRow,
  SYNC_UPLOAD_PHASES,
  type SyncUploadPhase,
} from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import {
  isStopped,
  type SyncPass,
} from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncReturnedTaskService } from "@repo/core/modules/sync/services/sync-returned-task/sync-returned-task.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { SyncWithdrawalOutboxService } from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";

const QUEUED_AT_ONCE = 200;

const EVERYTHING = new Date(0);

@Injectable()
export class SyncResendService {
  public constructor(
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly outboxes: SyncOutboxesService,
    private readonly withdrawals: SyncWithdrawalOutboxService,
    private readonly returned: SyncReturnedTaskService,
    private readonly statuses: SyncStatusService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
  ) {}

  public async queue(pass: SyncPass): Promise<void> {
    const { organisation, signal } = pass;
    if (!organisation.mustQueue) {
      return;
    }
    await this.statuses.show();
    for (const phase of SYNC_UPLOAD_PHASES) {
      await this.queuePhase(pass, phase);
    }
    if (isStopped(signal)) {
      return;
    }
    await this.withdrawals.sendAgain(organisation.writer);
    await this.returned.deleteCopiesAgain(organisation.writer);
    this.events.publish(
      new ResendStartedEvent(
        organisation.orgId,
        organisation.resends.startedAt,
      ),
    );
    organisation.queuedAgain(this.clock.now());
    await this.organisations.save(organisation);
  }

  public async read(organisation: SyncOrganisationAggregate): Promise<void> {
    if (!organisation.readsFirst) {
      return;
    }
    organisation.sendsAgain(
      this.clock.now(),
      await this.outboxes.waitingToResend(organisation.writer),
    );
    await this.saved(organisation);
  }

  public async sent(organisation: SyncOrganisationAggregate): Promise<void> {
    if (organisation.sentAgain(this.clock.now())) {
      await this.saved(organisation);
    }
  }

  private async queuePhase(
    { organisation: { writer }, signal }: SyncPass,
    phase: SyncUploadPhase,
  ): Promise<void> {
    const outbox = this.outboxes.of(phase);
    let after: ReturnType<typeof afterRow> = null;
    while (!isStopped(signal)) {
      const rows = await outbox.uploadPage({
        ...writer,
        since: EVERYTHING,
        again: true,
        after,
        limit: QUEUED_AT_ONCE,
      });
      const last = rows.at(-1);
      if (last === undefined) {
        return;
      }
      const ids = rows.map(({ id }) => id);
      await outbox.requeue(writer, ids);
      await this.withdrawals.remove(writer, { name: outbox.name, ids });
      after = afterRow(last);
    }
  }

  private async saved(organisation: SyncOrganisationAggregate): Promise<void> {
    await this.organisations.save(organisation);
    await this.statuses.show();
  }
}
