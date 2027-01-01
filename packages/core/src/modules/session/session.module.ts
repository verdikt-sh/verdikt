import { Module } from "@nestjs/common";
import { CoreAgentAccountModule } from "@repo/core/modules/agent-account/agent-account.module";
import { CoreAgentProviderModule } from "@repo/core/modules/agent-provider/agent-provider.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { FAKE_AGENT_PLUGIN_FOLDER } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.constants";
import {
  AGENT_PLUGIN_PORT,
  type AgentPluginPort,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";
import { FakeAgentPluginAdapter } from "@repo/core/modules/session/adapters/agent-plugin/fake-agent-plugin.adapter";
import { FileAgentPluginAdapter } from "@repo/core/modules/session/adapters/agent-plugin/file-agent-plugin.adapter";
import {
  COMMAND_MAILBOX_PORT,
  type CommandMailboxPort,
} from "@repo/core/modules/session/adapters/command-mailbox/command-mailbox.port";
import { FakeCommandMailboxAdapter } from "@repo/core/modules/session/adapters/command-mailbox/fake-command-mailbox.adapter";
import { FileCommandMailboxAdapter } from "@repo/core/modules/session/adapters/command-mailbox/file-command-mailbox.adapter";
import {
  CONVERSATION_STORE_PORT,
  type ConversationStorePort,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { FileConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/file-conversation-store.adapter";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import {
  HOOK_RECEIVER_PORT,
  type HookReceiverPort,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { NodeHttpHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/node-http-hook-receiver.adapter";
import { InMemoryTranscriptAdapter } from "@repo/core/modules/session/adapters/transcript/in-memory-transcript.adapter";
import { NodeTranscriptAdapter } from "@repo/core/modules/session/adapters/transcript/node-transcript.adapter";
import {
  TRANSCRIPT_PORT,
  type TranscriptPort,
} from "@repo/core/modules/session/adapters/transcript/transcript.port";
import { ClaudeWorkflowRunAdapter } from "@repo/core/modules/session/adapters/workflow-run/claude-workflow-run.adapter";
import { FakeWorkflowRunAdapter } from "@repo/core/modules/session/adapters/workflow-run/fake-workflow-run.adapter";
import {
  WORKFLOW_RUN_PORT,
  type WorkflowRunPort,
} from "@repo/core/modules/session/adapters/workflow-run/workflow-run.port";
import { ArchiveSessionCommandHandler } from "@repo/core/modules/session/commands/archive-session/archive-session.command-handler";
import { CreateSessionCommandHandler } from "@repo/core/modules/session/commands/create-session/create-session.command-handler";
import { MarkSessionReadCommandHandler } from "@repo/core/modules/session/commands/mark-session-read/mark-session-read.command-handler";
import { MarkSessionUnreadCommandHandler } from "@repo/core/modules/session/commands/mark-session-unread/mark-session-unread.command-handler";
import { RenameSessionCommandHandler } from "@repo/core/modules/session/commands/rename-session/rename-session.command-handler";
import { TurnSessionCommandHandler } from "@repo/core/modules/session/commands/turn-session/turn-session.command-handler";
import { ViewSessionCommandHandler } from "@repo/core/modules/session/commands/view-session/view-session.command-handler";
import { SessionEventRepository } from "@repo/core/modules/session/database/session-event/session-event.repository";
import { SESSION_EVENT_REPOSITORY } from "@repo/core/modules/session/database/session-event/session-event.repository.port";
import { SessionScreenRepository } from "@repo/core/modules/session/database/session-screen/session-screen.repository";
import { SESSION_SCREEN_REPOSITORY } from "@repo/core/modules/session/database/session-screen/session-screen.repository.port";
import { SESSION_DB } from "@repo/core/modules/session/database/session.tables";
import { SessionRepository } from "@repo/core/modules/session/database/session/session.repository";
import { SESSION_REPOSITORY } from "@repo/core/modules/session/database/session/session.repository.port";
import { ConversationChainDomainService } from "@repo/core/modules/session/domain/services/conversation-chain/conversation-chain.domain-service";
import { ConversationFileDomainService } from "@repo/core/modules/session/domain/services/conversation-file/conversation-file.domain-service";
import { ConversationHoldDomainService } from "@repo/core/modules/session/domain/services/conversation-hold/conversation-hold.domain-service";
import { ConversationScreenDomainService } from "@repo/core/modules/session/domain/services/conversation-screen/conversation-screen.domain-service";
import { FrictionSentenceDomainService } from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";
import { SessionEventPayloadDomainService } from "@repo/core/modules/session/domain/services/session-event-payload/session-event-payload.domain-service";
import { SessionPermissionDomainService } from "@repo/core/modules/session/domain/services/session-permission/session-permission.domain-service";
import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import { SessionStatusDomainService } from "@repo/core/modules/session/domain/services/session-status/session-status.domain-service";
import { SkillCallDomainService } from "@repo/core/modules/session/domain/services/skill-call/skill-call.domain-service";
import { StepOutputDomainService } from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";
import { WorkflowJournalDomainService } from "@repo/core/modules/session/domain/services/workflow-journal/workflow-journal.domain-service";
import { GetAgentInstructionQueryHandler } from "@repo/core/modules/session/queries/get-agent-instruction/get-agent-instruction.query-handler";
import { GetSessionScreenQueryHandler } from "@repo/core/modules/session/queries/get-session-screen/get-session-screen.query-handler";
import { ConversationHistoryService } from "@repo/core/modules/session/services/conversation-history/conversation-history.service";
import { ConversationHoldService } from "@repo/core/modules/session/services/conversation-hold/conversation-hold.service";
import { ConversationHomeService } from "@repo/core/modules/session/services/conversation-home/conversation-home.service";
import {
  CONVERSATION_QUEUE_TIMINGS,
  DEFAULT_CONVERSATION_QUEUE_TIMINGS,
} from "@repo/core/modules/session/services/conversation-queue/conversation-queue.config";
import { ConversationQueueService } from "@repo/core/modules/session/services/conversation-queue/conversation-queue.service";
import { EarlierConversationService } from "@repo/core/modules/session/services/earlier-conversation/earlier-conversation.service";
import { EarlierStepService } from "@repo/core/modules/session/services/earlier-step/earlier-step.service";
import { KeptConversationService } from "@repo/core/modules/session/services/kept-conversation/kept-conversation.service";
import { SessionAgentService } from "@repo/core/modules/session/services/session-agent/session-agent.service";
import { SessionCommandChannelService } from "@repo/core/modules/session/services/session-command-channel/session-command-channel.service";
import { SessionConversationBringBackService } from "@repo/core/modules/session/services/session-conversation-bring-back/session-conversation-bring-back.service";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionCopyService } from "@repo/core/modules/session/services/session-copy/session-copy.service";
import { SessionCountService } from "@repo/core/modules/session/services/session-count/session-count.service";
import { SessionEnvironmentService } from "@repo/core/modules/session/services/session-environment/session-environment.service";
import {
  DEFAULT_SESSION_EVENT_LOG_LIMITS,
  SESSION_EVENT_LOG_LIMITS,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.config";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { SessionFrictionService } from "@repo/core/modules/session/services/session-friction/session-friction.service";
import { SessionGestureService } from "@repo/core/modules/session/services/session-gesture/session-gesture.service";
import { SessionHookAnswersService } from "@repo/core/modules/session/services/session-hook-answers/session-hook-answers.service";
import { SessionHookConversationService } from "@repo/core/modules/session/services/session-hook-conversation/session-hook-conversation.service";
import { SessionHooksService } from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
import {
  DEFAULT_LAST_REPLY_TIMINGS,
  LAST_REPLY_TIMINGS,
} from "@repo/core/modules/session/services/session-last-reply/session-last-reply.config";
import { SessionLastReplyService } from "@repo/core/modules/session/services/session-last-reply/session-last-reply.service";
import { SessionLaunchService } from "@repo/core/modules/session/services/session-launch/session-launch.service";
import { SessionLeavingService } from "@repo/core/modules/session/services/session-leaving/session-leaving.service";
import { SessionMailboxService } from "@repo/core/modules/session/services/session-mailbox/session-mailbox.service";
import { SessionMessageService } from "@repo/core/modules/session/services/session-message/session-message.service";
import { SessionOpeningService } from "@repo/core/modules/session/services/session-opening/session-opening.service";
import { SessionPluginsService } from "@repo/core/modules/session/services/session-plugins/session-plugins.service";
import { SessionProgramService } from "@repo/core/modules/session/services/session-program/session-program.service";
import { SessionPromptService } from "@repo/core/modules/session/services/session-prompt/session-prompt.service";
import { SessionRecordService } from "@repo/core/modules/session/services/session-record/session-record.service";
import {
  DEFAULT_REPLY_FINISH_TIMINGS,
  REPLY_FINISH_TIMINGS,
} from "@repo/core/modules/session/services/session-reply-finish/session-reply-finish.config";
import { SessionReplyFinishService } from "@repo/core/modules/session/services/session-reply-finish/session-reply-finish.service";
import { SessionRightsService } from "@repo/core/modules/session/services/session-rights/session-rights.service";
import { SessionScreenService } from "@repo/core/modules/session/services/session-screen/session-screen.service";
import { SessionSkillCallService } from "@repo/core/modules/session/services/session-skill-call/session-skill-call.service";
import { SessionSkillsService } from "@repo/core/modules/session/services/session-skills/session-skills.service";
import {
  DEFAULT_STATUS_REPORT_TIMINGS,
  STATUS_REPORT_TIMINGS,
} from "@repo/core/modules/session/services/session-status-report/session-status-report.config";
import { SessionStatusReportService } from "@repo/core/modules/session/services/session-status-report/session-status-report.service";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import { SessionStorageService } from "@repo/core/modules/session/services/session-storage/session-storage.service";
import { SessionTitleService } from "@repo/core/modules/session/services/session-title/session-title.service";
import { SessionToolQuestionService } from "@repo/core/modules/session/services/session-tool-question/session-tool-question.service";
import {
  DEFAULT_UNHOOKED_REPORT_TIMINGS,
  UNHOOKED_REPORT_TIMINGS,
} from "@repo/core/modules/session/services/session-unhooked-report/session-unhooked-report.config";
import { SessionUnhookedReportService } from "@repo/core/modules/session/services/session-unhooked-report/session-unhooked-report.service";
import { SessionUsageService } from "@repo/core/modules/session/services/session-usage/session-usage.service";
import { SessionViewService } from "@repo/core/modules/session/services/session-view/session-view.service";
import { SessionWorkflowRunService } from "@repo/core/modules/session/services/session-workflow-run/session-workflow-run.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import { SessionService } from "@repo/core/modules/session/session.service";

@Module({
  imports: [
    CoreAgentAccountModule,
    CoreAgentProviderModule,
    CoreDeviceStorageModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(SESSION_DB),
    CoreDatabaseModule.provideReader(),
    { provide: SESSION_REPOSITORY, useClass: SessionRepository },
    { provide: SESSION_EVENT_REPOSITORY, useClass: SessionEventRepository },
    { provide: SESSION_SCREEN_REPOSITORY, useClass: SessionScreenRepository },
    {
      provide: SESSION_EVENT_LOG_LIMITS,
      useValue: DEFAULT_SESSION_EVENT_LOG_LIMITS,
    },
    {
      provide: STATUS_REPORT_TIMINGS,
      useValue: DEFAULT_STATUS_REPORT_TIMINGS,
    },
    {
      provide: UNHOOKED_REPORT_TIMINGS,
      useValue: DEFAULT_UNHOOKED_REPORT_TIMINGS,
    },
    {
      provide: LAST_REPLY_TIMINGS,
      useValue: DEFAULT_LAST_REPLY_TIMINGS,
    },
    {
      provide: REPLY_FINISH_TIMINGS,
      useValue: DEFAULT_REPLY_FINISH_TIMINGS,
    },
    {
      provide: CONVERSATION_QUEUE_TIMINGS,
      useValue: DEFAULT_CONVERSATION_QUEUE_TIMINGS,
    },
    {
      provide: HOOK_RECEIVER_PORT,
      useFactory: (config: CoreConfigService): HookReceiverPort =>
        config.getAdapterMode() === "fake"
          ? new FakeHookReceiverAdapter()
          : new NodeHttpHookReceiverAdapter(),
      inject: [CoreConfigService],
    },
    {
      provide: AGENT_PLUGIN_PORT,
      useFactory: (config: CoreConfigService): AgentPluginPort => {
        const executable = config.getAgentCommandExecutable();
        const client = config.getCommandClient();
        return config.getAdapterMode() === "fake"
          ? new FakeAgentPluginAdapter({
              folder: FAKE_AGENT_PLUGIN_FOLDER,
              executable,
              client,
            })
          : new FileAgentPluginAdapter({
              folder: config.dataPath("agent-plugin"),
              executable,
              client,
            });
      },
      inject: [CoreConfigService],
    },
    {
      provide: COMMAND_MAILBOX_PORT,
      useFactory: (config: CoreConfigService): CommandMailboxPort =>
        config.getAdapterMode() === "fake"
          ? new FakeCommandMailboxAdapter()
          : new FileCommandMailboxAdapter({
              folder: config.dataPath("command-mailbox"),
            }),
      inject: [CoreConfigService],
    },
    {
      provide: WORKFLOW_RUN_PORT,
      useFactory: (config: CoreConfigService): WorkflowRunPort =>
        config.getAdapterMode() === "fake"
          ? new FakeWorkflowRunAdapter()
          : new ClaudeWorkflowRunAdapter({
              root: config.dataPath("workflows"),
            }),
      inject: [CoreConfigService],
    },
    {
      provide: CONVERSATION_STORE_PORT,
      useFactory: (config: CoreConfigService): ConversationStorePort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryConversationStoreAdapter()
          : new FileConversationStoreAdapter({
              root: config.dataPath("conversations"),
            }),
      inject: [CoreConfigService],
    },
    {
      provide: TRANSCRIPT_PORT,
      useFactory: (config: CoreConfigService): TranscriptPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryTranscriptAdapter()
          : new NodeTranscriptAdapter(),
      inject: [CoreConfigService],
    },
    ConversationFileDomainService,
    ConversationChainDomainService,
    ConversationHoldDomainService,
    ConversationScreenDomainService,
    SessionPermissionDomainService,
    SessionStartDomainService,
    SessionStatusDomainService,
    SessionEventPayloadDomainService,
    SkillCallDomainService,
    FrictionSentenceDomainService,
    StepOutputDomainService,
    WorkflowJournalDomainService,
    SessionPluginsService,
    SessionMailboxService,
    SessionFrictionService,
    SessionGestureService,
    SessionLaunchService,
    SessionOpeningService,
    SessionAgentService,
    SessionEnvironmentService,
    SessionWriteService,
    SessionOpeningService,
    SessionEventLogService,
    SessionStatusService,
    SessionConversationBringBackService,
    KeptConversationService,
    SessionCopyService,
    SessionLeavingService,
    SessionConversationService,
    SessionCountService,
    ConversationHistoryService,
    ConversationHoldService,
    ConversationHomeService,
    EarlierConversationService,
    ConversationQueueService,
    SessionTitleService,
    SessionPromptService,
    SessionViewService,
    SessionSkillCallService,
    SessionSkillsService,
    SessionStatusReportService,
    SessionToolQuestionService,
    SessionReplyFinishService,
    SessionLastReplyService,
    SessionUnhookedReportService,
    SessionUsageService,
    SessionHookAnswersService,
    SessionHooksService,
    SessionHookConversationService,
    EarlierStepService,
    SessionWorkflowRunService,
    SessionCommandChannelService,
    SessionScreenService,
    SessionRecordService,
    SessionProgramService,
    SessionRightsService,
    SessionStorageService,
    SessionMessageService,
    SessionService,
    CreateSessionCommandHandler,
    RenameSessionCommandHandler,
    TurnSessionCommandHandler,
    ViewSessionCommandHandler,
    GetAgentInstructionQueryHandler,
    GetSessionScreenQueryHandler,
    MarkSessionReadCommandHandler,
    MarkSessionUnreadCommandHandler,
    ArchiveSessionCommandHandler,
  ],
  exports: [SessionService],
})
export class CoreSessionModule {}
