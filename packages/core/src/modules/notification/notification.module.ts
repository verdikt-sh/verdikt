import { type DynamicModule, Global, Module } from "@nestjs/common";
import { CoreCommandQuestionModule } from "@repo/core/modules/command-question/command-question.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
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
import {
  DelegatedPresenceAdapter,
  type PresenceDelegate,
} from "@repo/core/modules/notification/adapters/presence/delegated-presence.adapter";
import { FakePresenceAdapter } from "@repo/core/modules/notification/adapters/presence/fake-presence.adapter";
import {
  PRESENCE_PORT,
  type PresencePort,
} from "@repo/core/modules/notification/adapters/presence/presence.port";
import { AddNotifierToolCommandHandler } from "@repo/core/modules/notification/commands/add-notifier-tool/add-notifier-tool.command-handler";
import { ChangeNotifierToolCommandHandler } from "@repo/core/modules/notification/commands/change-notifier-tool/change-notifier-tool.command-handler";
import { ChooseNotificationEventCommandHandler } from "@repo/core/modules/notification/commands/choose-notification-event/choose-notification-event.command-handler";
import { OpenNotificationSettingsCommandHandler } from "@repo/core/modules/notification/commands/open-notification-settings/open-notification-settings.command-handler";
import { RemoveNotifierToolCommandHandler } from "@repo/core/modules/notification/commands/remove-notifier-tool/remove-notifier-tool.command-handler";
import { TestNotificationCommandHandler } from "@repo/core/modules/notification/commands/test-notification/test-notification.command-handler";
import { TestNotifierToolCommandHandler } from "@repo/core/modules/notification/commands/test-notifier-tool/test-notifier-tool.command-handler";
import { NOTIFICATION_DB } from "@repo/core/modules/notification/database/notification.tables";
import { NotifiedCommentCursorRepository } from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository";
import { NOTIFIED_COMMENT_CURSOR_REPOSITORY } from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository.port";
import { NotifiedStorageAlertRepository } from "@repo/core/modules/notification/database/notified-storage-alert/notified-storage-alert.repository";
import { NOTIFIED_STORAGE_ALERT_REPOSITORY } from "@repo/core/modules/notification/database/notified-storage-alert/notified-storage-alert.repository.port";
import { NotifierToolRepository } from "@repo/core/modules/notification/database/notifier-tool/notifier-tool.repository";
import { NOTIFIER_TOOL_REPOSITORY } from "@repo/core/modules/notification/database/notifier-tool/notifier-tool.repository.port";
import { AutomationProblemTextDomainService } from "@repo/core/modules/notification/domain/services/automation-problem-text/automation-problem-text.domain-service";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { QuestionTextDomainService } from "@repo/core/modules/notification/domain/services/question-text/question-text.domain-service";
import { TroubleTextDomainService } from "@repo/core/modules/notification/domain/services/trouble-text/trouble-text.domain-service";
import { NotificationService } from "@repo/core/modules/notification/notification.service";
import { GetNotificationPermissionQueryHandler } from "@repo/core/modules/notification/queries/get-notification-permission/get-notification-permission.query-handler";
import { GetNotificationPlacesQueryHandler } from "@repo/core/modules/notification/queries/get-notification-places/get-notification-places.query-handler";
import { ListSentNotificationsQueryHandler } from "@repo/core/modules/notification/queries/list-sent-notifications/list-sent-notifications.query-handler";
import { AccountNotificationService } from "@repo/core/modules/notification/services/account-notification/account-notification.service";
import { AutomationNotificationService } from "@repo/core/modules/notification/services/automation-notification/automation-notification.service";
import { CommandQuestionNotificationService } from "@repo/core/modules/notification/services/command-question-notification/command-question-notification.service";
import { CommentNotificationService } from "@repo/core/modules/notification/services/comment-notification/comment-notification.service";
import { HeldNotificationService } from "@repo/core/modules/notification/services/held-notification/held-notification.service";
import { NotificationAnswerService } from "@repo/core/modules/notification/services/notification-answer/notification-answer.service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { NotificationPlaceService } from "@repo/core/modules/notification/services/notification-place/notification-place.service";
import { NotifierToolMessageService } from "@repo/core/modules/notification/services/notifier-tool-message/notifier-tool-message.service";
import { NotifierToolPageService } from "@repo/core/modules/notification/services/notifier-tool-page/notifier-tool-page.service";
import { NotifierToolSendService } from "@repo/core/modules/notification/services/notifier-tool-send/notifier-tool-send.service";
import { QuestionAskService } from "@repo/core/modules/notification/services/question-ask/question-ask.service";
import { QuietTaskService } from "@repo/core/modules/notification/services/quiet-task/quiet-task.service";
import { ServerNotificationService } from "@repo/core/modules/notification/services/server-notification/server-notification.service";
import { SessionNotificationService } from "@repo/core/modules/notification/services/session-notification/session-notification.service";
import { StepClearanceService } from "@repo/core/modules/notification/services/step-clearance/step-clearance.service";
import { StepNotificationService } from "@repo/core/modules/notification/services/step-notification/step-notification.service";
import {
  SAY_STORAGE_ALERT,
  type SayStorageAlert,
} from "@repo/core/modules/notification/services/storage-notification/storage-alert-words.port";
import { StorageNotificationService } from "@repo/core/modules/notification/services/storage-notification/storage-notification.service";
import { TaskStartNotificationService } from "@repo/core/modules/notification/services/task-start-notification/task-start-notification.service";
import { ToolQuestionNotificationService } from "@repo/core/modules/notification/services/tool-question-notification/tool-question-notification.service";
import { UnsentNotificationService } from "@repo/core/modules/notification/services/unsent-notification/unsent-notification.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreTeamModule } from "@repo/core/modules/team/team.module";
import { CoreToolModule } from "@repo/core/modules/tool/tool.module";

export interface NotificationModuleOptions {
  notifier: NotifierDelegates;
  presence: PresenceDelegate;
  sayStorageAlert: SayStorageAlert;
}

@Global()
@Module({})
export class CoreNotificationModule {
  public static forRoot({
    notifier,
    presence,
    sayStorageAlert,
  }: NotificationModuleOptions): DynamicModule {
    return {
      module: CoreNotificationModule,
      imports: [
        CoreCommandQuestionModule,
        CoreFlowModule,
        CoreFlowSecretModule,
        CorePreferenceModule,
        CoreRepoModule,
        CoreSessionModule,
        CoreTaskModule,
        CoreTeamModule,
        CoreToolModule,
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
        { provide: NOTIFIER_TOOL_REPOSITORY, useClass: NotifierToolRepository },
        {
          provide: PRESENCE_PORT,
          useFactory: (config: CoreConfigService): PresencePort =>
            config.getAdapterMode() === "fake"
              ? new FakePresenceAdapter()
              : new DelegatedPresenceAdapter(presence),
          inject: [CoreConfigService],
        },
        { provide: SAY_STORAGE_ALERT, useValue: sayStorageAlert },
        AutomationProblemTextDomainService,
        NotificationTextDomainService,
        QuestionTextDomainService,
        TroubleTextDomainService,
        NotificationPlaceService,
        NotificationAnswerService,
        QuestionAskService,
        HeldNotificationService,
        NotifierToolMessageService,
        NotifierToolSendService,
        NotifierToolPageService,
        NotificationDeliveryService,
        SessionNotificationService,
        StepNotificationService,
        ToolQuestionNotificationService,
        StepClearanceService,
        AutomationNotificationService,
        TaskStartNotificationService,
        AccountNotificationService,
        UnsentNotificationService,
        ServerNotificationService,
        QuietTaskService,
        CommandQuestionNotificationService,
        CommentNotificationService,
        StorageNotificationService,
        NotificationService,
        GetNotificationPermissionQueryHandler,
        TestNotificationCommandHandler,
        OpenNotificationSettingsCommandHandler,
        ChooseNotificationEventCommandHandler,
        AddNotifierToolCommandHandler,
        RemoveNotifierToolCommandHandler,
        ChangeNotifierToolCommandHandler,
        TestNotifierToolCommandHandler,
        GetNotificationPlacesQueryHandler,
        ListSentNotificationsQueryHandler,
      ],
      exports: [NotificationService],
    };
  }
}
