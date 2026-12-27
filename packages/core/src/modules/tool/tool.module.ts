import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFileWatcherModule } from "@repo/core/modules/file-watcher/file-watcher.module";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CoreOpenInModule } from "@repo/core/modules/open-in/open-in.module";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { FakeToolAskAdapter } from "@repo/core/modules/tool/adapters/tool-ask/fake-tool-ask.adapter";
import { RefusingToolAskAdapter } from "@repo/core/modules/tool/adapters/tool-ask/refusing-tool-ask.adapter";
import {
  TOOL_ASK_PORT,
  type ToolAskPort,
} from "@repo/core/modules/tool/adapters/tool-ask/tool-ask.port";
import { InMemoryToolDiskAdapter } from "@repo/core/modules/tool/adapters/tool-disk/in-memory-tool-disk.adapter";
import { NodeToolDiskAdapter } from "@repo/core/modules/tool/adapters/tool-disk/node-tool-disk.adapter";
import {
  TOOL_DISK_PORT,
  type ToolDiskPort,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { RemoveToolCommandHandler } from "@repo/core/modules/tool/commands/remove-tool/remove-tool.command-handler";
import { RunToolCommandHandler } from "@repo/core/modules/tool/commands/run-tool/run-tool.command-handler";
import { ShowToolFileCommandHandler } from "@repo/core/modules/tool/commands/show-tool-file/show-tool-file.command-handler";
import { StopToolCallCommandHandler } from "@repo/core/modules/tool/commands/stop-tool-call/stop-tool-call.command-handler";
import { ToolCallRepository } from "@repo/core/modules/tool/database/tool-call/tool-call.repository";
import { TOOL_CALL_REPOSITORY } from "@repo/core/modules/tool/database/tool-call/tool-call.repository.port";
import { TOOL_DB } from "@repo/core/modules/tool/database/tool.tables";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import { ToolArgumentsDomainService } from "@repo/core/modules/tool/domain/services/tool-arguments/tool-arguments.domain-service";
import { ToolCommentDomainService } from "@repo/core/modules/tool/domain/services/tool-comment/tool-comment.domain-service";
import { ToolEndingDomainService } from "@repo/core/modules/tool/domain/services/tool-ending/tool-ending.domain-service";
import { ToolGateDomainService } from "@repo/core/modules/tool/domain/services/tool-gate/tool-gate.domain-service";
import { ToolHeaderDomainService } from "@repo/core/modules/tool/domain/services/tool-header/tool-header.domain-service";
import { ToolLanguageDomainService } from "@repo/core/modules/tool/domain/services/tool-language/tool-language.domain-service";
import { ToolNameDomainService } from "@repo/core/modules/tool/domain/services/tool-name/tool-name.domain-service";
import { ToolNeighbourDomainService } from "@repo/core/modules/tool/domain/services/tool-neighbour/tool-neighbour.domain-service";
import { ToolResultDomainService } from "@repo/core/modules/tool/domain/services/tool-result/tool-result.domain-service";
import { ToolValuesDomainService } from "@repo/core/modules/tool/domain/services/tool-values/tool-values.domain-service";
import { GetToolQueryHandler } from "@repo/core/modules/tool/queries/get-tool/get-tool.query-handler";
import { ListLastToolCallsQueryHandler } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.query-handler";
import { ListToolCallsQueryHandler } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.query-handler";
import { ListToolFilesQueryHandler } from "@repo/core/modules/tool/queries/list-tool-files/list-tool-files.query-handler";
import { ListToolGroupsQueryHandler } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.query-handler";
import { ToolCallListService } from "@repo/core/modules/tool/services/tool-call-list/tool-call-list.service";
import { ToolCallWatchService } from "@repo/core/modules/tool/services/tool-call-watch/tool-call-watch.service";
import { ToolCallService } from "@repo/core/modules/tool/services/tool-call/tool-call.service";
import { ToolCatalogService } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { ToolDetailService } from "@repo/core/modules/tool/services/tool-detail/tool-detail.service";
import { ToolFolderReadService } from "@repo/core/modules/tool/services/tool-folder-read/tool-folder-read.service";
import { ToolProcessService } from "@repo/core/modules/tool/services/tool-process/tool-process.service";
import { ToolStandingService } from "@repo/core/modules/tool/services/tool-standing/tool-standing.service";
import { ToolTrustService } from "@repo/core/modules/tool/services/tool-trust/tool-trust.service";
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
    {
      provide: TOOL_ASK_PORT,
      useFactory: (config: CoreConfigService): ToolAskPort =>
        config.getAdapterMode() === "fake"
          ? new FakeToolAskAdapter()
          : new RefusingToolAskAdapter(),
      inject: [CoreConfigService],
    },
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
    ToolGateDomainService,
    ToolEndingDomainService,
    ToolResultDomainService,
    ToolFolderReadService,
    ToolCatalogService,
    ToolStandingService,
    ToolTrustService,
    ToolDetailService,
    ToolProcessService,
    ToolCallWatchService,
    ToolCallService,
    ToolCallListService,
    ToolService,
    ListToolGroupsQueryHandler,
    GetToolQueryHandler,
    ShowToolFileCommandHandler,
    RemoveToolCommandHandler,
    RunToolCommandHandler,
    StopToolCallCommandHandler,
    ListToolCallsQueryHandler,
    ListLastToolCallsQueryHandler,
    ListToolFilesQueryHandler,
  ],
  exports: [ToolService],
})
export class CoreToolModule {}
