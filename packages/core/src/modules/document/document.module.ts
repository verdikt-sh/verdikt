import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { AddDocumentCommandHandler } from "@repo/core/modules/document/commands/add-document/add-document.command-handler";
import { DeleteDocumentCommandHandler } from "@repo/core/modules/document/commands/delete-document/delete-document.command-handler";
import { DismissDocumentOfferCommandHandler } from "@repo/core/modules/document/commands/dismiss-document-offer/dismiss-document-offer.command-handler";
import { RemoveAddedDocumentCommandHandler } from "@repo/core/modules/document/commands/remove-added-document/remove-added-document.command-handler";
import { DOCUMENT_DB } from "@repo/core/modules/document/database/document.tables";
import { OutsideDocumentRepository } from "@repo/core/modules/document/database/outside-document/outside-document.repository";
import { OUTSIDE_DOCUMENT_REPOSITORY } from "@repo/core/modules/document/database/outside-document/outside-document.repository.port";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { DocumentListDomainService } from "@repo/core/modules/document/domain/services/document-list/document-list.domain-service";
import { FileKindDomainService } from "@repo/core/modules/document/domain/services/file-kind/file-kind.domain-service";
import { CheckPathsQueryHandler } from "@repo/core/modules/document/queries/check-paths/check-paths.query-handler";
import { ListDocumentsQueryHandler } from "@repo/core/modules/document/queries/list-documents/list-documents.query-handler";
import { ListWorktreeFilesQueryHandler } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.query-handler";
import { ReadDocumentQueryHandler } from "@repo/core/modules/document/queries/read-document/read-document.query-handler";
import { ReadWorktreeFileQueryHandler } from "@repo/core/modules/document/queries/read-worktree-file/read-worktree-file.query-handler";
import { DocumentListService } from "@repo/core/modules/document/services/document-list/document-list.service";
import { DocumentSessionService } from "@repo/core/modules/document/services/document-session/document-session.service";
import { DocumentTurnService } from "@repo/core/modules/document/services/document-turn/document-turn.service";
import { DocumentWatchService } from "@repo/core/modules/document/services/document-watch/document-watch.service";
import { FileContentService } from "@repo/core/modules/document/services/file-content/file-content.service";
import { OutsideDocumentService } from "@repo/core/modules/document/services/outside-document/outside-document.service";
import { TaskFolderSignalService } from "@repo/core/modules/document/services/task-folder-signal/task-folder-signal.service";
import { WorktreeFileListService } from "@repo/core/modules/document/services/worktree-file-list/worktree-file-list.service";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [CoreWorktreeModule, CoreTaskModule],
  providers: [
    CoreDatabaseModule.provideTables(DOCUMENT_DB),
    {
      provide: OUTSIDE_DOCUMENT_REPOSITORY,
      useClass: OutsideDocumentRepository,
    },
    DocumentListDomainService,
    FileKindDomainService,
    FileContentService,
    OutsideDocumentService,
    DocumentListService,
    TaskFolderSignalService,
    DocumentWatchService,
    WorktreeFileListService,
    DocumentTurnService,
    DocumentSessionService,
    DocumentService,
    ListDocumentsQueryHandler,
    ReadDocumentQueryHandler,
    ReadWorktreeFileQueryHandler,
    CheckPathsQueryHandler,
    ListWorktreeFilesQueryHandler,
    AddDocumentCommandHandler,
    RemoveAddedDocumentCommandHandler,
    DismissDocumentOfferCommandHandler,
    DeleteDocumentCommandHandler,
  ],
  exports: [DocumentService],
})
export class CoreDocumentModule {}
