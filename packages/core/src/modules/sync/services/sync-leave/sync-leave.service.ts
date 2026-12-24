import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { OrganisationLeftEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-left.event";
import { SyncMoveService } from "@repo/core/modules/sync/services/sync-move/sync-move.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncRunnersService } from "@repo/core/modules/sync/services/sync-runners/sync-runners.service";
import { SyncWithdrawalOutboxService } from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";
import { SyncWithdrawalService } from "@repo/core/modules/sync/services/sync-withdrawal/sync-withdrawal.service";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";

@Injectable()
export class SyncLeaveService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly runners: SyncRunnersService,
    private readonly pokes: SyncPokeService,
    private readonly outboxes: SyncOutboxesService,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
    private readonly comments: CommentService,
    private readonly documents: ShareableDocumentService,
    private readonly team: TeamService,
    private readonly activities: TaskActivityService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly moves: SyncMoveService,
    private readonly withdrawals: SyncWithdrawalService,
    private readonly withdrawalOutbox: SyncWithdrawalOutboxService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async disconnect(orgId: string): Promise<void> {
    const at = this.clock.now();
    const rows = await this.organisations.findOfOrganisation(orgId);
    for (const row of rows) {
      row.leave(at);
    }
    await this.organisations.save(rows);
    await this.leave(orgId);
  }

  public async resume(): Promise<void> {
    try {
      const leaving = await this.organisations.findLeaving();
      for (const orgId of new Set(leaving.map((row) => row.orgId))) {
        await this.leave(orgId);
      }
    } catch (error) {
      this.logger.warn("an organisation could not be left", { err: error });
    }
    await this.withdrawals.withdrawFlowConversations();
    await this.moves.resume();
  }

  private async leave(orgId: string): Promise<void> {
    await this.server.disconnect(orgId);
    await this.runners.remove(orgId);
    this.pokes.close(orgId);
    await this.outboxes.close(orgId);
    await this.withdrawalOutbox.forget(orgId);
    await this.preferences.detachOrganisation(orgId);
    const personal = await this.preferences.localIdentity(this.clock.now());
    await this.tasks.leaveOrganisation(orgId, personal);
    await this.comments.leaveOrganisation(orgId, personal);
    await this.documents.leaveOrganisation(orgId, personal);
    await this.team.leaveOrganisation(orgId);
    await this.activities.leaveOrganisation(orgId);
    for (const row of await this.organisations.findOfOrganisation(orgId)) {
      await this.organisations.delete(row);
    }
    if ((await this.preferences.get("currentOrganisation")) === orgId) {
      await this.preferences.set("currentOrganisation", null);
    }
    this.events.publish(new OrganisationLeftEvent(orgId));
  }
}
