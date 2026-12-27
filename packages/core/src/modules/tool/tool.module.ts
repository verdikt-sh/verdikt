import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreFileWatcherModule } from "@repo/core/modules/file-watcher/file-watcher.module";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CoreOpenInModule } from "@repo/core/modules/open-in/open-in.module";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { InMemoryToolDiskAdapter } from "@repo/core/modules/tool/adapters/tool-disk/in-memory-tool-disk.adapter";
import { NodeToolDiskAdapter } from "@repo/core/modules/tool/adapters/tool-disk/node-tool-disk.adapter";
import {
  TOOL_DISK_PORT,
  type ToolDiskPort,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { RemoveToolCommandHandler } from "@repo/core/modules/tool/commands/remove-tool/remove-tool.command-handler";
import { ShowToolFileCommandHandler } from "@repo/core/modules/tool/commands/show-tool-file/show-tool-file.command-handler";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import { ToolCommentDomainService } from "@repo/core/modules/tool/domain/services/tool-comment/tool-comment.domain-service";
import { ToolHeaderDomainService } from "@repo/core/modules/tool/domain/services/tool-header/tool-header.domain-service";
import { ToolLanguageDomainService } from "@repo/core/modules/tool/domain/services/tool-language/tool-language.domain-service";
import { ToolNameDomainService } from "@repo/core/modules/tool/domain/services/tool-name/tool-name.domain-service";
import { ToolValuesDomainService } from "@repo/core/modules/tool/domain/services/tool-values/tool-values.domain-service";
import { GetToolQueryHandler } from "@repo/core/modules/tool/queries/get-tool/get-tool.query-handler";
import { ListToolGroupsQueryHandler } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.query-handler";
import { ToolCatalogService } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { ToolFolderReadService } from "@repo/core/modules/tool/services/tool-folder-read/tool-folder-read.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { CoreTrustModule } from "@repo/core/modules/trust/trust.module";

@Module({
  imports: [
    CoreFileWatcherModule,
    CoreOpenInModule,
    CoreRepoModule,
    CoreTrustModule,
  ],
  providers: [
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
    ToolLanguageDomainService,
    ToolCommentDomainService,
    ToolValuesDomainService,
    ToolHeaderDomainService,
    ToolApprovalDomainService,
    ToolFolderReadService,
    ToolCatalogService,
    ToolService,
    ListToolGroupsQueryHandler,
    GetToolQueryHandler,
    ShowToolFileCommandHandler,
    RemoveToolCommandHandler,
  ],
  exports: [ToolService],
})
export class CoreToolModule {}
