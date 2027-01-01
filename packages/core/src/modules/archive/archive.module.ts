import { Module } from "@nestjs/common";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { ArchiveTaskCommandHandler } from "@repo/core/modules/archive/commands/archive-task/archive-task.command-handler";
import { DownloadConversationCommandHandler } from "@repo/core/modules/archive/commands/download-conversation/download-conversation.command-handler";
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
import { GetArchivedTaskQueryHandler } from "@repo/core/modules/archive/queries/get-archived-task/get-archived-task.query-handler";
import { GetRestoreRunQueryHandler } from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.query-handler";
import { GetWorktreePresenceQueryHandler } from "@repo/core/modules/archive/queries/get-worktree-presence/get-worktree-presence.query-handler";
import { ListArchivedDocumentsQueryHandler } from "@repo/core/modules/archive/queries/list-archived-documents/list-archived-documents.query-handler";
import { ListConversationsHereQueryHandler } from "@repo/core/modules/archive/queries/list-conversations-here/list-conversations-here.query-handler";
import { ListServerConversationsQueryHandler } from "@repo/core/modules/archive/queries/list-server-conversations/list-server-conversations.query-handler";
import { ListUncommittedQueryHandler } from "@repo/core/modules/archive/queries/list-uncommitted/list-uncommitted.query-handler";
import { ReadArchivedConversationQueryHandler } from "@repo/core/modules/archive/queries/read-archived-conversation/read-archived-conversation.query-handler";
import { ReadArchivedDocumentBytesQueryHandler } from "@repo/core/modules/archive/queries/read-archived-document-bytes/read-archived-document-bytes.query-handler";
import { ReadArchivedDocumentQueryHandler } from "@repo/core/modules/archive/queries/read-archived-document/read-archived-document.query-handler";
import { ArchiveRunService } from "@repo/core/modules/archive/services/archive-run/archive-run.service";
import { ArchivedConversationService } from "@repo/core/modules/archive/services/archived-conversation/archived-conversation.service";
import { ArchivedDocumentService } from "@repo/core/modules/archive/services/archived-document/archived-document.service";
import { ArchivedTaskService } from "@repo/core/modules/archive/services/archived-task/archived-task.service";
import { DeletedFlowService } from "@repo/core/modules/archive/services/deleted-flow/deleted-flow.service";
import { MovedDocumentsService } from "@repo/core/modules/archive/services/moved-documents/moved-documents.service";
import { RemovalHoldService } from "@repo/core/modules/archive/services/removal-hold/removal-hold.service";
import { RestoreRunService } from "@repo/core/modules/archive/services/restore-run/restore-run.service";
import { RestoreWatchService } from "@repo/core/modules/archive/services/restore-run/restore-watch.service";
import { RestoreService } from "@repo/core/modules/archive/services/restore-run/restore.service";
import { UnattendedArchiveService } from "@repo/core/modules/archive/services/unattended-archive/unattended-archive.service";
import { WorktreePresenceService } from "@repo/core/modules/archive/services/worktree-presence/worktree-presence.service";
import { CoreAutomationModule } from "@repo/core/modules/automation/automation.module";
import { CoreConversationDownloadModule } from "@repo/core/modules/conversation-download/conversation-download.module";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CorePortModule } from "@repo/core/modules/port/port.module";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreShareableDocumentModule } from "@repo/core/modules/shareable-document/shareable-document.module";
import { CoreStorageMoveModule } from "@repo/core/modules/storage-move/storage-move.module";
import { CoreTaskPanelModule } from "@repo/core/modules/task-panel/task-panel.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreDeviceStorageModule,
    CoreAutomationModule,
    CoreTaskModule,
    CoreScriptModule,
    CoreDocumentModule,
    CoreWorktreeModule,
    CorePortModule,
    CoreSessionModule,
    CoreTaskPanelModule,
    CoreFlowModule,
    CoreShareableDocumentModule,
    CoreConversationDownloadModule,
    CoreStorageMoveModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(ARCHIVE_DB),
    { provide: ARCHIVE_RUN_REPOSITORY, useClass: ArchiveRunRepository },
    { provide: RESTORE_RUN_REPOSITORY, useClass: RestoreRunRepository },
    ArchiveRunService,
    RemovalHoldService,
    RestoreWatchService,
    MovedDocumentsService,
    RestoreRunService,
    UnattendedArchiveService,
    WorktreePresenceService,
    RestoreService,
    ArchiveService,
    DeletedFlowService,
    ArchivedTaskService,
    ArchivedDocumentService,
    ArchivedConversationService,
    ReadArchivedConversationQueryHandler,
    ListConversationsHereQueryHandler,
    ListServerConversationsQueryHandler,
    DownloadConversationCommandHandler,
    GetArchivedTaskQueryHandler,
    ListArchivedDocumentsQueryHandler,
    ReadArchivedDocumentQueryHandler,
    ReadArchivedDocumentBytesQueryHandler,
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
