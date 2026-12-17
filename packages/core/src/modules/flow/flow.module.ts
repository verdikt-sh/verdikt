import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFileWatcherModule } from "@repo/core/modules/file-watcher/file-watcher.module";
import { FakeFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FsFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fs-flow-disk.adapter";
import { NextStepCommandHandler } from "@repo/core/modules/flow/commands/next-step/next-step.command-handler";
import { OpenFlowCommandHandler } from "@repo/core/modules/flow/commands/open-flow/open-flow.command-handler";
import { FlowRunRepository } from "@repo/core/modules/flow/database/flow-run/flow-run.repository";
import { FLOW_RUN_REPOSITORY } from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FLOW_DB } from "@repo/core/modules/flow/database/flow.tables";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQueryHandler } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query-handler";
import { GetFlowQueryHandler } from "@repo/core/modules/flow/queries/get-flow/get-flow.query-handler";
import { ListFlowGroupsQueryHandler } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query-handler";
import { ListFlowsQueryHandler } from "@repo/core/modules/flow/queries/list-flows/list-flows.query-handler";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowFolderReadService } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import { FlowFolderWatchService } from "@repo/core/modules/flow/services/flow-folder-watch/flow-folder-watch.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { StepAdvanceService } from "@repo/core/modules/flow/services/step-advance/step-advance.service";
import { StepWorkService } from "@repo/core/modules/flow/services/step-work/step-work.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CoreOpenInModule } from "@repo/core/modules/open-in/open-in.module";
import { CoreOrganisationPluginModule } from "@repo/core/modules/organisation-plugin/organisation-plugin.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreSkillModule } from "@repo/core/modules/skill/skill.module";

@Module({
  imports: [
    CoreFileWatcherModule,
    CoreSkillModule,
    CoreSessionModule,
    CoreOrganisationPluginModule,
    CoreOpenInModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(FLOW_DB),
    { provide: FLOW_RUN_REPOSITORY, useClass: FlowRunRepository },
    {
      provide: FLOW_DISK_PORT,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): FlowDiskPort =>
        config.getAdapterMode() === "fake"
          ? new FakeFlowDiskAdapter()
          : new FsFlowDiskAdapter(logging.child({ context: "flow" })),
      inject: [CoreConfigService, LoggingService],
    },
    StepIdDomainService,
    FlowResolutionDomainService,
    FlowExpansionDomainService,
    FlowService,
    FlowRunRecoveryService,
    FlowFolderWatchService,
    FlowFolderReadService,
    FlowCatalogService,
    StepAdvanceService,
    StepWorkService,
    ListFlowsQueryHandler,
    GetFlowRunQueryHandler,
    NextStepCommandHandler,
    OpenFlowCommandHandler,
    ListFlowGroupsQueryHandler,
    GetFlowQueryHandler,
  ],
  exports: [FlowService],
})
export class CoreFlowModule {}
