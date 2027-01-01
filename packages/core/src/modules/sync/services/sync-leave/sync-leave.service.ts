import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { LabelService } from "@repo/core/modules/label/label.service";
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
import { SyncOnlyOnServerService } from "@repo/core/modules/sync/services/sync-only-on-server/sync-only-on-server.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncReturnService } from "@repo/core/modules/sync/services/sync-return/sync-return.service";
import { SyncRunnersService } from "@repo/core/modules/sync/services/sync-runners/sync-runners.service";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";
import { SyncWithdrawalService } from "@repo/core/modules/sync/services/sync-withdrawal/sync-withdrawal.service";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";

export interface LeaveOptions {
  leavesBehind: boolean;
}

@Injectable()
export class SyncLeaveService {
  private readonly logger: LoggerPort;
  private held = false;
  private finishing: Promise<void> | null = null;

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
    private readonly labels: LabelService,
    private readonly team: TeamService,
    private readonly activities: TaskActivityService,
    private readonly automations: AutomationService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly moves: SyncMoveService,
    private readonly withdrawals: SyncWithdrawalService,
    private readonly returns: SyncReturnService,
    private readonly unsent: SyncUnsentService,
    private readonly retries: SyncRetryService,
    private readonly onlyThere: SyncOnlyOnServerService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public disconnect(orgId: string, options: LeaveOptions): Promise<void> {
    return this.onlyThere.whileNothingLeaves(orgId, () =>
      this.disconnectNow(orgId, options),
    );
  }

  public async resume(): Promise<void> {
    await this.finish();
    await this.returns.resume();
    await this.withdrawals.withdrawFlowConversations();
    await this.moves.resume();
  }

  public async resumeHeld(): Promise<void> {
    if (!this.held && this.finishing === null) {
      return;
    }
    this.finishing ??= this.finish().finally(() => {
      this.finishing = null;
    });
    await this.finishing;
  }

  private async disconnectNow(
    orgId: string,
    { leavesBehind }: LeaveOptions,
  ): Promise<void> {
    if (!leavesBehind) {
      await this.onlyThere.assertNothing({ orgId, taskId: null });
    }
    const at = this.clock.now();
    const rows = await this.organisations.findOfOrganisation(orgId);
    for (const row of rows) {
      row.leave(at);
    }
    await this.organisations.save(rows);
    await this.leave(orgId, false);
  }

  private async finish(): Promise<void> {
    try {
      const leaving = await this.organisations.findLeaving();
      const waited = this.held;
      this.held =
        leaving.length > 0 && (await this.server.hasUnreadableSession());
      if (this.held) {
        this.logger.warn(
          "an organisation waits for the keychain before it is left",
        );
        return;
      }
      for (const orgId of new Set(leaving.map((row) => row.orgId))) {
        await this.leave(orgId, waited);
      }
    } catch (error) {
      this.logger.warn("an organisation could not be left", { err: error });
    }
  }

  private async leave(orgId: string, waited: boolean): Promise<void> {
    const keepsSession =
      waited && !(await this.server.disconnectUnlessOpened(orgId));
    if (!waited) {
      await this.server.disconnect(orgId);
    }
    await this.runners.remove(orgId);
    this.pokes.close(orgId);
    this.retries.stop(orgId);
    await this.outboxes.close(orgId);
    await this.unsent.forget(orgId);
    await this.preferences.detachOrganisation(orgId);
    await this.returns.leaveOrganisation(orgId);
    const personal = await this.preferences.localIdentity(this.clock.now());
    await this.tasks.leaveOrganisation(orgId, personal);
    await this.comments.leaveOrganisation(orgId, personal);
    await this.documents.leaveOrganisation(orgId, personal);
    await this.labels.leaveOrganisation(orgId);
    await this.team.leaveOrganisation(orgId);
    await this.activities.leaveOrganisation(orgId);
    await this.automations.leaveOrganisation(orgId, personal);
    for (const row of await this.organisations.findOfOrganisation(orgId)) {
      await this.organisations.delete(row);
    }
    if (
      !keepsSession &&
      (await this.preferences.get("currentOrganisation")) === orgId
    ) {
      await this.preferences.set("currentOrganisation", null);
    }
    this.events.publish(new OrganisationLeftEvent(orgId));
  }
}
