import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { PullResult } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { RollbackEvidence } from "@repo/core/modules/sync/domain/services/server-rollback/rollback-clue.types";
import { ServerRollbackDomainService } from "@repo/core/modules/sync/domain/services/server-rollback/server-rollback.domain-service";
import { ServerRolledBackEvent } from "@repo/core/modules/sync/domain/sync-organisation/server-rolled-back.event";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import type { SyncSeenEpoch } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";

export type RollbackFound = "none" | "resending" | "owed";

export interface PullToJudge {
  asked: RollbackEvidence["known"];
  answer: Pick<PullResult, "reached" | "history">;
}

interface Judged extends RollbackEvidence {
  epoch: SyncSeenEpoch | null;
}

@Injectable()
export class SyncRollbackService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly rollbacks: ServerRollbackDomainService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly pokes: SyncPokeService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async foundInPull(
    organisation: SyncOrganisationAggregate,
    { asked, answer: { reached, history } }: PullToJudge,
  ): Promise<RollbackFound> {
    const found = await this.found(organisation, {
      known: asked,
      answer: {
        lastMutationId: history?.lastMutationId ?? null,
        reached,
        follows: history?.follows ?? null,
      },
      epoch: history?.epoch ?? null,
    });
    if (found === "none" && history !== null) {
      organisation.saw(history.epoch);
    }
    return found;
  }

  public foundInPush(
    organisation: SyncOrganisationAggregate,
    lastMutationId: number,
  ): Promise<RollbackFound> {
    return this.found(organisation, {
      known: {
        lastMutationId: organisation.lastMutationId,
        cursor: organisation.cursor,
      },
      answer: { lastMutationId, reached: null, follows: null },
      epoch: null,
    });
  }

  public async startOwed(
    organisation: SyncOrganisationAggregate,
  ): Promise<void> {
    if (organisation.startOwed(this.clock.now())) {
      await this.started(organisation, null);
    }
  }

  private async found(
    organisation: SyncOrganisationAggregate,
    { epoch, ...evidence }: Judged,
  ): Promise<RollbackFound> {
    if (organisation.mustQueue) {
      return "resending";
    }
    const clue = this.rollbacks.clueIn(evidence);
    if (clue === null) {
      return "none";
    }
    const { lastMutationId, reached } = evidence.answer;
    const starts = organisation.rolledBack({
      epoch,
      lastMutationId,
      reached,
      at: this.clock.now(),
    });
    if (starts) {
      await this.started(organisation, clue);
      return "resending";
    }
    this.logger.warn(
      "the server went back in time again, so this device waits before it sends its work once more",
      { clue, from: organisation.resends.owedAt?.toISOString() },
    );
    this.pokes.rolledBack(organisation.orgId);
    await this.organisations.save(organisation);
    return "owed";
  }

  private async started(
    organisation: SyncOrganisationAggregate,
    clue: string | null,
  ): Promise<void> {
    this.logger.warn(
      "the server went back in time, so this device sends its work again",
      { clue },
    );
    await this.organisations.save(organisation);
    this.pokes.rolledBack(organisation.orgId);
    this.events.publish(new ServerRolledBackEvent(organisation.orgId));
  }
}
