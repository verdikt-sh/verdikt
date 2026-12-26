import { Module } from "@nestjs/common";
import { DeleteDocumentCommandHandler } from "@repo/core/modules/document/commands/delete-document/delete-document.command-handler";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { DocumentListDomainService } from "@repo/core/modules/document/domain/services/document-list/document-list.domain-service";
import { FileKindDomainService } from "@repo/core/modules/document/domain/services/file-kind/file-kind.domain-service";
import { CheckPathsQueryHandler } from "@repo/core/modules/document/queries/check-paths/check-paths.query-handler";
import { ListDocumentsQueryHandler } from "@repo/core/modules/document/queries/list-documents/list-documents.query-handler";
import { ListWorktreeFilesQueryHandler } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.query-handler";
import { ReadDocumentBytesQueryHandler } from "@repo/core/modules/document/queries/read-document-bytes/read-document-bytes.query-handler";
import { ReadDocumentQueryHandler } from "@repo/core/modules/document/queries/read-document/read-document.query-handler";
import { ReadWorktreeFileQueryHandler } from "@repo/core/modules/document/queries/read-worktree-file/read-worktree-file.query-handler";
import { DocumentFingerprintService } from "@repo/core/modules/document/services/document-fingerprint/document-fingerprint.service";
import { DocumentListService } from "@repo/core/modules/document/services/document-list/document-list.service";
import { DocumentTurnService } from "@repo/core/modules/document/services/document-turn/document-turn.service";
import { DocumentWatchService } from "@repo/core/modules/document/services/document-watch/document-watch.service";
import { DocumentWorkService } from "@repo/core/modules/document/services/document-work/document-work.service";
import { FileContentService } from "@repo/core/modules/document/services/file-content/file-content.service";
import { TaskFolderSignalService } from "@repo/core/modules/document/services/task-folder-signal/task-folder-signal.service";
import { WorktreeFileListService } from "@repo/core/modules/document/services/worktree-file-list/worktree-file-list.service";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [CoreWorktreeModule, CoreTaskModule, CoreVariantModule],
  providers: [
    DocumentListDomainService,
    FileKindDomainService,
    FileContentService,
    DocumentFingerprintService,
    DocumentListService,
    TaskFolderSignalService,
    DocumentWatchService,
    WorktreeFileListService,
    DocumentTurnService,
    DocumentWorkService,
    DocumentService,
    ListDocumentsQueryHandler,
    ReadDocumentQueryHandler,
    ReadDocumentBytesQueryHandler,
    ReadWorktreeFileQueryHandler,
    CheckPathsQueryHandler,
    ListWorktreeFilesQueryHandler,
    DeleteDocumentCommandHandler,
  ],
  exports: [DocumentService],
})
export class CoreDocumentModule {}
