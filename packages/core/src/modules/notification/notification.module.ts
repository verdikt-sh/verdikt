import { type DynamicModule, Global, Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import {
  DelegatedNotifierAdapter,
  type NotifierDelegates,
} from "@repo/core/modules/notification/adapters/notifier/delegated-notifier.adapter";
import { FakeNotifierAdapter } from "@repo/core/modules/notification/adapters/notifier/fake-notifier.adapter";
import {
  NOTIFIER_PORT,
  type NotifierPort,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import { OpenNotificationSettingsCommandHandler } from "@repo/core/modules/notification/commands/open-notification-settings/open-notification-settings.command-handler";
import { TestNotificationCommandHandler } from "@repo/core/modules/notification/commands/test-notification/test-notification.command-handler";
import { NOTIFICATION_DB } from "@repo/core/modules/notification/database/notification.tables";
import { NotifiedCommentCursorRepository } from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository";
import { NOTIFIED_COMMENT_CURSOR_REPOSITORY } from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository.port";
import { NotifiedStorageAlertRepository } from "@repo/core/modules/notification/database/notified-storage-alert/notified-storage-alert.repository";
import { NOTIFIED_STORAGE_ALERT_REPOSITORY } from "@repo/core/modules/notification/database/notified-storage-alert/notified-storage-alert.repository.port";
import { AutomationProblemTextDomainService } from "@repo/core/modules/notification/domain/services/automation-problem-text/automation-problem-text.domain-service";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationService } from "@repo/core/modules/notification/notification.service";
import { GetNotificationPermissionQueryHandler } from "@repo/core/modules/notification/queries/get-notification-permission/get-notification-permission.query-handler";
import { AutomationNotificationService } from "@repo/core/modules/notification/services/automation-notification/automation-notification.service";
import { CommandQuestionNotificationService } from "@repo/core/modules/notification/services/command-question-notification/command-question-notification.service";
import { CommentNotificationService } from "@repo/core/modules/notification/services/comment-notification/comment-notification.service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { QuietTaskService } from "@repo/core/modules/notification/services/quiet-task/quiet-task.service";
import { SessionNotificationService } from "@repo/core/modules/notification/services/session-notification/session-notification.service";
import { StepClearanceService } from "@repo/core/modules/notification/services/step-clearance/step-clearance.service";
import { StepNotificationService } from "@repo/core/modules/notification/services/step-notification/step-notification.service";
import {
  SAY_STORAGE_ALERT,
  type SayStorageAlert,
} from "@repo/core/modules/notification/services/storage-notification/storage-alert-words.port";
import { StorageNotificationService } from "@repo/core/modules/notification/services/storage-notification/storage-notification.service";
import { ToolQuestionNotificationService } from "@repo/core/modules/notification/services/tool-question-notification/tool-question-notification.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreTeamModule } from "@repo/core/modules/team/team.module";

export interface NotificationModuleOptions {
  notifier: NotifierDelegates;
  sayStorageAlert: SayStorageAlert;
}

@Global()
@Module({})
export class CoreNotificationModule {
  public static forRoot({
    notifier,
    sayStorageAlert,
  }: NotificationModuleOptions): DynamicModule {
    return {
      module: CoreNotificationModule,
      imports: [
        CoreFlowModule,
        CorePreferenceModule,
        CoreSessionModule,
        CoreTaskModule,
        CoreTeamModule,
      ],
      providers: [
        CoreDatabaseModule.provideTables(NOTIFICATION_DB),
        {
          provide: NOTIFIED_COMMENT_CURSOR_REPOSITORY,
          useClass: NotifiedCommentCursorRepository,
        },
        {
          provide: NOTIFIED_STORAGE_ALERT_REPOSITORY,
          useClass: NotifiedStorageAlertRepository,
        },
        {
          provide: NOTIFIER_PORT,
          useFactory: (config: CoreConfigService): NotifierPort =>
            config.getAdapterMode() === "fake"
              ? new FakeNotifierAdapter()
              : new DelegatedNotifierAdapter(notifier),
          inject: [CoreConfigService],
        },
        { provide: SAY_STORAGE_ALERT, useValue: sayStorageAlert },
        AutomationProblemTextDomainService,
        NotificationTextDomainService,
        NotificationDeliveryService,
        SessionNotificationService,
        StepNotificationService,
        ToolQuestionNotificationService,
        StepClearanceService,
        AutomationNotificationService,
        QuietTaskService,
        CommandQuestionNotificationService,
        CommentNotificationService,
        StorageNotificationService,
        NotificationService,
        GetNotificationPermissionQueryHandler,
        TestNotificationCommandHandler,
        OpenNotificationSettingsCommandHandler,
      ],
      exports: [NotificationService],
    };
  }
}
