import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { KeepTaskPanelCommandHandler } from "@repo/core/modules/task-panel/commands/keep-task-panel/keep-task-panel.command-handler";
import { TASK_PANEL_DB } from "@repo/core/modules/task-panel/database/task-panel.tables";
import { TaskPanelRepository } from "@repo/core/modules/task-panel/database/task-panel/task-panel.repository";
import { TASK_PANEL_REPOSITORY } from "@repo/core/modules/task-panel/database/task-panel/task-panel.repository.port";
import { ListTaskPanelsQueryHandler } from "@repo/core/modules/task-panel/queries/list-task-panels/list-task-panels.query-handler";
import { TaskPanelService } from "@repo/core/modules/task-panel/task-panel.service";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(TASK_PANEL_DB),
    { provide: TASK_PANEL_REPOSITORY, useClass: TaskPanelRepository },
    TaskPanelService,
    ListTaskPanelsQueryHandler,
    KeepTaskPanelCommandHandler,
  ],
  exports: [TaskPanelService],
})
export class CoreTaskPanelModule {}
