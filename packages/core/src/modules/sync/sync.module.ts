import {
  type DynamicModule,
  Global,
  Module,
  type Provider,
  type Type,
} from "@nestjs/common";
import { CoreAutomationModule } from "@repo/core/modules/automation/automation.module";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreCommentModule } from "@repo/core/modules/comment/comment.module";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreLabelModule } from "@repo/core/modules/label/label.module";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { CoreShareableDocumentModule } from "@repo/core/modules/shareable-document/shareable-document.module";
import { DisconnectCommandHandler } from "@repo/core/modules/sync/commands/disconnect/disconnect.command-handler";
import { DismissUnsentCommandHandler } from "@repo/core/modules/sync/commands/dismiss-unsent/dismiss-unsent.command-handler";
import { MoveTaskToOrganisationCommandHandler } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command-handler";
import { MoveTaskToPersonalCommandHandler } from "@repo/core/modules/sync/commands/move-task-to-personal/move-task-to-personal.command-handler";
import { RetryUnsentCommandHandler } from "@repo/core/modules/sync/commands/retry-unsent/retry-unsent.command-handler";
import { WakeSyncCommandHandler } from "@repo/core/modules/sync/commands/wake-sync/wake-sync.command-handler";
import { SyncOrganisationRepository } from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository";
import { SYNC_ORGANISATION_REPOSITORY } from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { SYNC_DB } from "@repo/core/modules/sync/database/sync.tables";
import { UnsentWriteRepository } from "@repo/core/modules/sync/database/unsent-write/unsent-write.repository";
import { UNSENT_WRITE_REPOSITORY } from "@repo/core/modules/sync/database/unsent-write/unsent-write.repository.port";
import { ServerRollbackDomainService } from "@repo/core/modules/sync/domain/services/server-rollback/server-rollback.domain-service";
import { SyncPushPageDomainService } from "@repo/core/modules/sync/domain/services/sync-push-page/sync-push-page.domain-service";
import { SyncStatusDomainService } from "@repo/core/modules/sync/domain/services/sync-status/sync-status.domain-service";
import type { SyncedName } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import { GetSyncAnnouncementQueryHandler } from "@repo/core/modules/sync/queries/get-sync-announcement/get-sync-announcement.query-handler";
import { GetSyncStatusQueryHandler } from "@repo/core/modules/sync/queries/get-sync-status/get-sync-status.query-handler";
import { GetUnsentTextQueryHandler } from "@repo/core/modules/sync/queries/get-unsent-text/get-unsent-text.query-handler";
import { ListUnsentQueryHandler } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.query-handler";
import { SyncAnnouncementService } from "@repo/core/modules/sync/services/sync-announcement/sync-announcement.service";
import { SyncDocumentCarryService } from "@repo/core/modules/sync/services/sync-document-carry/sync-document-carry.service";
import { SyncDocumentService } from "@repo/core/modules/sync/services/sync-document/sync-document.service";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { SyncHolderService } from "@repo/core/modules/sync/services/sync-holder/sync-holder.service";
import { SyncIsolateService } from "@repo/core/modules/sync/services/sync-isolate/sync-isolate.service";
import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { SyncMoveService } from "@repo/core/modules/sync/services/sync-move/sync-move.service";
import { SyncOnlyOnServerService } from "@repo/core/modules/sync/services/sync-only-on-server/sync-only-on-server.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncProgressService } from "@repo/core/modules/sync/services/sync-progress/sync-progress.service";
import { SyncPullService } from "@repo/core/modules/sync/services/sync-pull/sync-pull.service";
import { SyncPushService } from "@repo/core/modules/sync/services/sync-push/sync-push.service";
import { SyncReceiveService } from "@repo/core/modules/sync/services/sync-receive/sync-receive.service";
import { SyncRefusalService } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.service";
import { SyncResendService } from "@repo/core/modules/sync/services/sync-resend/sync-resend.service";
import { SyncRestoreService } from "@repo/core/modules/sync/services/sync-restore/sync-restore.service";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncReturnService } from "@repo/core/modules/sync/services/sync-return/sync-return.service";
import { SyncReturnedTaskService } from "@repo/core/modules/sync/services/sync-returned-task/sync-returned-task.service";
import { SyncRollbackService } from "@repo/core/modules/sync/services/sync-rollback/sync-rollback.service";
import { SyncRunnersService } from "@repo/core/modules/sync/services/sync-runners/sync-runners.service";
import { SyncSendService } from "@repo/core/modules/sync/services/sync-send/sync-send.service";
import { FakeSyncSessionService } from "@repo/core/modules/sync/services/sync-session/fake-sync-session.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { SyncSettleService } from "@repo/core/modules/sync/services/sync-settle/sync-settle.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { FakeUnsentListService } from "@repo/core/modules/sync/services/sync-unsent-list/fake-unsent-list.service";
import { SyncUnsentListService } from "@repo/core/modules/sync/services/sync-unsent-list/sync-unsent-list.service";
import { UNSENT_LIST } from "@repo/core/modules/sync/services/sync-unsent-list/unsent-list.port";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";
import { SyncUploadService } from "@repo/core/modules/sync/services/sync-upload/sync-upload.service";
import { SyncWithdrawalOutboxService } from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";
import { SyncWithdrawalService } from "@repo/core/modules/sync/services/sync-withdrawal/sync-withdrawal.service";
import { UnsentArgsService } from "@repo/core/modules/sync/services/unsent-args/unsent-args.service";
import { ActivityUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/activity-unsent-subject.service";
import { AutomationUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/automation-unsent-subject.service";
import { CommentUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/comment-unsent-subject.service";
import { DocumentUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/document-unsent-subject.service";
import { LabelNameUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/label-name-unsent-subject.service";
import { LabelUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/label-unsent-subject.service";
import { ResolutionUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/resolution-unsent-subject.service";
import { TaskUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/task-unsent-subject.service";
import { ThreadUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/thread-unsent-subject.service";
import {
  UNSENT_SUBJECTS,
  type UnsentSubjectPort,
} from "@repo/core/modules/sync/services/unsent-subject/unsent-subject.port";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { CoreTaskActivityModule } from "@repo/core/modules/task-activity/task-activity.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreTeamModule } from "@repo/core/modules/team/team.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

const UNSENT_SUBJECT_SERVICES: Record<SyncedName, Type<UnsentSubjectPort>> = {
  "task.save": TaskUnsentSubjectService,
  "commentThread.save": ThreadUnsentSubjectService,
  "comment.save": CommentUnsentSubjectService,
  "commentThread.resolve": ResolutionUnsentSubjectService,
  "document.save": DocumentUnsentSubjectService,
  "taskActivity.save": ActivityUnsentSubjectService,
  "automation.save": AutomationUnsentSubjectService,
  "task.label": LabelUnsentSubjectService,
  "labelName.save": LabelNameUnsentSubjectService,
};

export interface SyncModuleOptions {
  scriptFile: string | null;
}

function provideSyncSession(scriptFile: string | null): Provider {
  if (scriptFile === null) {
    return SyncSessionService;
  }
  return {
    provide: SyncSessionService,
    useFactory: (
      server: ServerService,
      preferences: PreferenceService,
      clock: ClockService,
      logging: LoggingService,
    ): SyncSessionService =>
      new FakeSyncSessionService({
        server,
        preferences,
        clock,
        logging,
        scriptFile,
      }),
    inject: [ServerService, PreferenceService, ClockService, LoggingService],
  };
}

function provideUnsentList(scriptFile: string | null): Provider {
  return scriptFile === null
    ? { provide: UNSENT_LIST, useExisting: SyncUnsentListService }
    : {
        provide: UNSENT_LIST,
        useFactory: (real: SyncUnsentListService) =>
          new FakeUnsentListService(real, scriptFile),
        inject: [SyncUnsentListService],
      };
}

@Global()
@Module({})
export class CoreSyncModule {
  public static forRoot({ scriptFile }: SyncModuleOptions): DynamicModule {
    return {
      module: CoreSyncModule,
      imports: [
        CoreTaskModule,
        CoreTaskActivityModule,
        CoreAutomationModule,
        CoreTeamModule,
        CoreShareableDocumentModule,
        CoreCommentModule,
        CoreLabelModule,
        CorePreferenceModule,
        CoreWorktreeModule,
      ],
      providers: [
        CoreDatabaseModule.provideTables(SYNC_DB),
        {
          provide: SYNC_ORGANISATION_REPOSITORY,
          useClass: SyncOrganisationRepository,
        },
        { provide: UNSENT_WRITE_REPOSITORY, useClass: UnsentWriteRepository },
        provideSyncSession(scriptFile),
        UnsentArgsService,
        ...Object.values(UNSENT_SUBJECT_SERVICES),
        {
          provide: UNSENT_SUBJECTS,
          useFactory: (...subjects: UnsentSubjectPort[]) =>
            Object.fromEntries(
              Object.keys(UNSENT_SUBJECT_SERVICES).map((name, index) => [
                name,
                subjects[index],
              ]),
            ),
          inject: Object.values(UNSENT_SUBJECT_SERVICES),
        },
        SyncUnsentListService,
        provideUnsentList(scriptFile),
        DismissUnsentCommandHandler,
        ListUnsentQueryHandler,
        GetUnsentTextQueryHandler,
        RetryUnsentCommandHandler,
        SyncEngineService,
        SyncIsolateService,
        SyncReceiveService,
        SyncResendService,
        SyncRollbackService,
        ServerRollbackDomainService,
        SyncRetryService,
        SyncSendService,
        SyncSettleService,
        SyncUnsentService,
        SyncUploadService,
        SyncOutboxesService,
        SyncDocumentCarryService,
        SyncPokeService,
        SyncRunnersService,
        SyncPushService,
        SyncOnlyOnServerService,
        SyncLeaveService,
        SyncHolderService,
        SyncMoveService,
        SyncReturnedTaskService,
        SyncReturnService,
        SyncPullService,
        SyncRefusalService,
        SyncDocumentService,
        SyncRestoreService,
        SyncStatusDomainService,
        SyncPushPageDomainService,
        SyncProgressService,
        SyncStatusService,
        SyncWithdrawalOutboxService,
        SyncWithdrawalService,
        SyncService,
        GetSyncStatusQueryHandler,
        SyncAnnouncementService,
        GetSyncAnnouncementQueryHandler,
        DisconnectCommandHandler,
        WakeSyncCommandHandler,
        MoveTaskToOrganisationCommandHandler,
        MoveTaskToPersonalCommandHandler,
      ],
      exports: [SyncService],
    };
  }
}
