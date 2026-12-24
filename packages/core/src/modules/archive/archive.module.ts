import { Module } from "@nestjs/common";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { ArchiveTaskCommandHandler } from "@repo/core/modules/archive/commands/archive-task/archive-task.command-handler";
import { RestoreSessionCommandHandler } from "@repo/core/modules/archive/commands/restore-session/restore-session.command-handler";
import { RestoreTaskCommandHandler } from "@repo/core/modules/archive/commands/restore-task/restore-task.command-handler";
import { RestoreWorktreeCommandHandler } from "@repo/core/modules/archive/commands/restore-worktree/restore-worktree.command-handler";
import { ArchiveRunRepository } from "@repo/core/modules/archive/database/archive-run/archive-run.repository";
import { ARCHIVE_RUN_REPOSITORY } from "@repo/core/modules/archive/database/archive-run/archive-run.repository.port";
import { ARCHIVE_DB } from "@repo/core/modules/archive/database/archive.tables";
import { RestoreRunRepository } from "@repo/core/modules/archive/database/restore-run/restore-run.repository";
import { RESTORE_RUN_REPOSITORY } from "@repo/core/modules/archive/database/restore-run/restore-run.repository.port";
import { AwaitArchiveQueryHandler } from "@repo/core/modules/archive/queries/await-archive/await-archive.query-handler";
import { AwaitRestoreQueryHandler } from "@repo/core/modules/archive/queries/await-restore/await-restore.query-handler";
import { GetRestoreRunQueryHandler } from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.query-handler";
import { GetWorktreePresenceQueryHandler } from "@repo/core/modules/archive/queries/get-worktree-presence/get-worktree-presence.query-handler";
import { ListUncommittedQueryHandler } from "@repo/core/modules/archive/queries/list-uncommitted/list-uncommitted.query-handler";
import { ArchiveRunService } from "@repo/core/modules/archive/services/archive-run/archive-run.service";
import { DeletedFlowService } from "@repo/core/modules/archive/services/deleted-flow/deleted-flow.service";
import { RestoreRunService } from "@repo/core/modules/archive/services/restore-run/restore-run.service";
import { RestoreWatchService } from "@repo/core/modules/archive/services/restore-run/restore-watch.service";
import { RestoreService } from "@repo/core/modules/archive/services/restore-run/restore.service";
import { WorktreePresenceService } from "@repo/core/modules/archive/services/worktree-presence/worktree-presence.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CorePortModule } from "@repo/core/modules/port/port.module";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskPanelModule } from "@repo/core/modules/task-panel/task-panel.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreTaskModule,
    CoreScriptModule,
    CoreDocumentModule,
    CoreWorktreeModule,
    CorePortModule,
    CoreSessionModule,
    CoreTaskPanelModule,
    CoreVariantModule,
    CoreFlowModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(ARCHIVE_DB),
    { provide: ARCHIVE_RUN_REPOSITORY, useClass: ArchiveRunRepository },
    { provide: RESTORE_RUN_REPOSITORY, useClass: RestoreRunRepository },
    ArchiveRunService,
    RestoreWatchService,
    RestoreRunService,
    WorktreePresenceService,
    RestoreService,
    ArchiveService,
    DeletedFlowService,
    ArchiveTaskCommandHandler,
    AwaitArchiveQueryHandler,
    ListUncommittedQueryHandler,
    RestoreTaskCommandHandler,
    RestoreSessionCommandHandler,
    GetRestoreRunQueryHandler,
    AwaitRestoreQueryHandler,
    GetWorktreePresenceQueryHandler,
    RestoreWorktreeCommandHandler,
  ],
  exports: [ArchiveService],
})
export class CoreArchiveModule {}
