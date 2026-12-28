import { Inject, Injectable } from "@nestjs/common";
import type {
  SyncOutbox,
  SyncOutboxEntry,
} from "@repo/core/libs/sync/sync-outbox";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { PUSH_MUTATIONS_MAX } from "@repo/core/modules/sync/domain/services/sync-push-page/sync-push-page.domain-service";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import {
  afterRow,
  nextUploadPhase,
  receivesIn,
  sentIn,
  type SyncUploadPosition,
} from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import type { SyncPass } from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import {
  type SendTarget,
  SyncIsolateService,
} from "@repo/core/modules/sync/services/sync-isolate/sync-isolate.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";

const FROM_THE_TABLES = -1;

export interface UploadPage {
  outbox: SyncOutbox;
  position: SyncUploadPosition;
  entries: readonly SyncOutboxEntry[];
}

function positionOf({ upload }: SyncOrganisationAggregate): SyncUploadPosition {
  return { phase: upload?.phase ?? "tasks", after: upload?.after ?? null };
}

@Injectable()
export class SyncUploadService {
  public constructor(
    private readonly outboxes: SyncOutboxesService,
    private readonly isolate: SyncIsolateService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly statuses: SyncStatusService,
    private readonly clock: ClockService,
  ) {}

  public async page(
    organisation: SyncOrganisationAggregate,
  ): Promise<UploadPage> {
    const position = positionOf(organisation);
    const outbox = this.outboxes.of(position.phase);
    const rows = await outbox.uploadPage({
      ...organisation.writer,
      since: organisation.uploadSince,
      after: position.after,
      limit: PUSH_MUTATIONS_MAX,
    });
    return {
      outbox,
      position,
      entries: rows.map((args) => ({ args, revision: FROM_THE_TABLES })),
    };
  }

  public async upload(
    pass: SyncPass,
    meanwhile: () => Promise<void>,
  ): Promise<boolean> {
    const { organisation, signal } = pass;
    while (!signal.aborted) {
      const { outbox, position, entries } = await this.page(organisation);
      if (entries.length === 0) {
        const next = nextUploadPhase(position.phase);
        if (next === null) {
          organisation.uploadFinished(this.clock.now());
          await this.saved(organisation);
          return true;
        }
        await this.reached(pass, {
          position: { phase: next, after: null },
          counted: 0,
        });
        continue;
      }
      const settled = new Set<string>();
      const uncounted = new Set<string>();
      const { writer } = organisation;
      const settle: SendTarget["passed"] = (rows) => {
        for (const { args } of rows) settled.add(args.id);
        return Promise.resolve();
      };
      const target: SendTarget = {
        outbox,
        passed: settle,
        dropped: settle,
        givenBack: (refused) => settle(refused.map(({ entry }) => entry)),
        answered: () => {},
        unsent: async (unsent) => {
          const ids = unsent.map(({ entry: { args } }) => args.id);
          for (const id of ids) uncounted.add(id);
          await outbox.requeue(writer, ids);
          for (const id of ids) settled.add(id);
        },
        saved: () => Promise.resolve(),
        meanwhile: receivesIn(position.phase)
          ? meanwhile
          : () => Promise.resolve(),
      };
      const sent = await this.isolate.send(pass, {
        target,
        entries,
        counts: true,
      });
      const waiting = entries.findIndex(({ args }) => !settled.has(args.id));
      const done = waiting === -1 ? entries : entries.slice(0, waiting);
      const reached = done.at(-1);
      await this.reached(pass, {
        position: {
          phase: position.phase,
          after:
            reached === undefined ? position.after : afterRow(reached.args),
        },
        counted: done.filter(({ args }) => !uncounted.has(args.id)).length,
      });
      if (!sent) {
        return false;
      }
    }
    return false;
  }

  private async reached(
    { organisation, nudge }: SyncPass,
    { position, counted }: { position: SyncUploadPosition; counted: number },
  ): Promise<void> {
    organisation.pageUploaded({
      position,
      lastMutationId: organisation.lastMutationId,
      sent: sentIn(position.phase, counted),
      at: this.clock.now(),
    });
    await this.saved(organisation);
    if (receivesIn(position.phase) && position.after === null) {
      nudge.ring();
    }
  }

  private async saved(organisation: SyncOrganisationAggregate): Promise<void> {
    await this.organisations.save(organisation);
    await this.statuses.show();
  }
}
