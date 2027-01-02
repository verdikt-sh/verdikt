import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFileWatcherModule } from "@repo/core/modules/file-watcher/file-watcher.module";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CoreOpenInModule } from "@repo/core/modules/open-in/open-in.module";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { TOOL_ASK_PORT } from "@repo/core/modules/tool/adapters/tool-ask/tool-ask.port";
import { InMemoryToolDiskAdapter } from "@repo/core/modules/tool/adapters/tool-disk/in-memory-tool-disk.adapter";
import { NodeToolDiskAdapter } from "@repo/core/modules/tool/adapters/tool-disk/node-tool-disk.adapter";
import {
  TOOL_DISK_PORT,
  type ToolDiskPort,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { AnswerToolQuestionCommandHandler } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.command-handler";
import { CreateToolFileCommandHandler } from "@repo/core/modules/tool/commands/create-tool-file/create-tool-file.command-handler";
import { RemoveToolCommandHandler } from "@repo/core/modules/tool/commands/remove-tool/remove-tool.command-handler";
import { RunToolCommandHandler } from "@repo/core/modules/tool/commands/run-tool/run-tool.command-handler";
import { ShowToolFileCommandHandler } from "@repo/core/modules/tool/commands/show-tool-file/show-tool-file.command-handler";
import { StopToolCallCommandHandler } from "@repo/core/modules/tool/commands/stop-tool-call/stop-tool-call.command-handler";
import { ToolCallRepository } from "@repo/core/modules/tool/database/tool-call/tool-call.repository";
import { TOOL_CALL_REPOSITORY } from "@repo/core/modules/tool/database/tool-call/tool-call.repository.port";
import { TOOL_DB } from "@repo/core/modules/tool/database/tool.tables";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import { ToolArgumentsDomainService } from "@repo/core/modules/tool/domain/services/tool-arguments/tool-arguments.domain-service";
import { ToolCommandDomainService } from "@repo/core/modules/tool/domain/services/tool-command/tool-command.domain-service";
import { ToolCommentDomainService } from "@repo/core/modules/tool/domain/services/tool-comment/tool-comment.domain-service";
import { ToolEndingDomainService } from "@repo/core/modules/tool/domain/services/tool-ending/tool-ending.domain-service";
import { ToolGateDomainService } from "@repo/core/modules/tool/domain/services/tool-gate/tool-gate.domain-service";
import { ToolHeaderDomainService } from "@repo/core/modules/tool/domain/services/tool-header/tool-header.domain-service";
import { ToolHoldDomainService } from "@repo/core/modules/tool/domain/services/tool-hold/tool-hold.domain-service";
import { ToolLanguageDomainService } from "@repo/core/modules/tool/domain/services/tool-language/tool-language.domain-service";
import { ToolNameDomainService } from "@repo/core/modules/tool/domain/services/tool-name/tool-name.domain-service";
import { ToolNeighbourDomainService } from "@repo/core/modules/tool/domain/services/tool-neighbour/tool-neighbour.domain-service";
import { ToolResultDomainService } from "@repo/core/modules/tool/domain/services/tool-result/tool-result.domain-service";
import { ToolTaskEnvironmentDomainService } from "@repo/core/modules/tool/domain/services/tool-task-environment/tool-task-environment.domain-service";
import { ToolTellingDomainService } from "@repo/core/modules/tool/domain/services/tool-telling/tool-telling.domain-service";
import { ToolTriggerAnswerDomainService } from "@repo/core/modules/tool/domain/services/tool-trigger-answer/tool-trigger-answer.domain-service";
import { ToolValuesDomainService } from "@repo/core/modules/tool/domain/services/tool-values/tool-values.domain-service";
import { GetToolGuideQueryHandler } from "@repo/core/modules/tool/queries/get-tool-guide/get-tool-guide.query-handler";
import { GetToolQueryHandler } from "@repo/core/modules/tool/queries/get-tool/get-tool.query-handler";
import { ListLastToolCallsQueryHandler } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.query-handler";
import { ListTaskToolCallsQueryHandler } from "@repo/core/modules/tool/queries/list-task-tool-calls/list-task-tool-calls.query-handler";
import { ListToolCallsQueryHandler } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.query-handler";
import { ListToolFilesQueryHandler } from "@repo/core/modules/tool/queries/list-tool-files/list-tool-files.query-handler";
import { ListToolGroupsQueryHandler } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.query-handler";
import { ListTriggerToolsQueryHandler } from "@repo/core/modules/tool/queries/list-trigger-tools/list-trigger-tools.query-handler";
import { ToolCallListService } from "@repo/core/modules/tool/services/tool-call-list/tool-call-list.service";
import { ToolCallTurnService } from "@repo/core/modules/tool/services/tool-call-turn/tool-call-turn.service";
import { ToolCallWatchService } from "@repo/core/modules/tool/services/tool-call-watch/tool-call-watch.service";
import { ToolCallService } from "@repo/core/modules/tool/services/tool-call/tool-call.service";
import { ToolCatalogService } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { ToolCommandService } from "@repo/core/modules/tool/services/tool-command/tool-command.service";
import { ToolConversationService } from "@repo/core/modules/tool/services/tool-conversation/tool-conversation.service";
import { ToolDetailService } from "@repo/core/modules/tool/services/tool-detail/tool-detail.service";
import { ToolFolderReadService } from "@repo/core/modules/tool/services/tool-folder-read/tool-folder-read.service";
import { ToolHoldService } from "@repo/core/modules/tool/services/tool-hold/tool-hold.service";
import { ToolLeftOutService } from "@repo/core/modules/tool/services/tool-left-out/tool-left-out.service";
import { ToolNewService } from "@repo/core/modules/tool/services/tool-new/tool-new.service";
import { ToolNotifierService } from "@repo/core/modules/tool/services/tool-notifier/tool-notifier.service";
import { ToolOfferService } from "@repo/core/modules/tool/services/tool-offer/tool-offer.service";
import { ToolOpeningService } from "@repo/core/modules/tool/services/tool-opening/tool-opening.service";
import { ToolProcessService } from "@repo/core/modules/tool/services/tool-process/tool-process.service";
import { ToolQuestionDeskService } from "@repo/core/modules/tool/services/tool-question-desk/tool-question-desk.service";
import { ToolQuestionViewService } from "@repo/core/modules/tool/services/tool-question-view/tool-question-view.service";
import { ToolStandingService } from "@repo/core/modules/tool/services/tool-standing/tool-standing.service";
import { ToolStartService } from "@repo/core/modules/tool/services/tool-start/tool-start.service";
import { ToolTaskService } from "@repo/core/modules/tool/services/tool-task/tool-task.service";
import { ToolTriggerService } from "@repo/core/modules/tool/services/tool-trigger/tool-trigger.service";
import { ToolTrustService } from "@repo/core/modules/tool/services/tool-trust/tool-trust.service";
import { UnattendedToolService } from "@repo/core/modules/tool/services/unattended-tool/unattended-tool.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { CoreTrustModule } from "@repo/core/modules/trust/trust.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreFileWatcherModule,
    CoreFlowSecretModule,
    CoreOpenInModule,
    CoreRepoModule,
    CoreTrustModule,
    CoreWorktreeModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(TOOL_DB),
    { provide: TOOL_CALL_REPOSITORY, useClass: ToolCallRepository },
    { provide: TOOL_ASK_PORT, useExisting: ToolQuestionDeskService },
    {
      provide: TOOL_DISK_PORT,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): ToolDiskPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryToolDiskAdapter()
          : new NodeToolDiskAdapter(logging.child({ context: "tool" })),
      inject: [CoreConfigService, LoggingService],
    },
    ToolNameDomainService,
    ToolNeighbourDomainService,
    ToolLanguageDomainService,
    ToolCommentDomainService,
    ToolValuesDomainService,
    ToolHeaderDomainService,
    ToolApprovalDomainService,
    ToolArgumentsDomainService,
    ToolHoldDomainService,
    ToolGateDomainService,
    ToolEndingDomainService,
    ToolResultDomainService,
    ToolTriggerAnswerDomainService,
    ToolTaskEnvironmentDomainService,
    ToolFolderReadService,
    ToolCatalogService,
    ToolOfferService,
    ToolStandingService,
    ToolTaskService,
    ToolTrustService,
    ToolStartService,
    ToolDetailService,
    ToolProcessService,
    ToolCallWatchService,
    ToolHoldService,
    ToolConversationService,
    ToolLeftOutService,
    ToolQuestionViewService,
    ToolQuestionDeskService,
    ToolNewService,
    ToolOpeningService,
    ToolCallService,
    ToolCallTurnService,
    ToolCallListService,
    ToolCommandDomainService,
    ToolTellingDomainService,
    ToolCommandService,
    UnattendedToolService,
    ToolNotifierService,
    ToolTriggerService,
    ToolService,
    ListToolGroupsQueryHandler,
    ListTriggerToolsQueryHandler,
    GetToolQueryHandler,
    GetToolGuideQueryHandler,
    CreateToolFileCommandHandler,
    ShowToolFileCommandHandler,
    RemoveToolCommandHandler,
    RunToolCommandHandler,
    StopToolCallCommandHandler,
    ListToolCallsQueryHandler,
    ListLastToolCallsQueryHandler,
    ListToolFilesQueryHandler,
    AnswerToolQuestionCommandHandler,
    ListTaskToolCallsQueryHandler,
  ],
  exports: [ToolService],
})
export class CoreToolModule {}
