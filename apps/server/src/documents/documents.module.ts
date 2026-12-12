import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { BlobStoreModule } from "~/blob-store/blob-store.module";
import { UploadDocumentCommandHandler } from "~/documents/commands/upload-document/upload-document.command-handler";
import { DocumentSettingsRepository } from "~/documents/database/document-settings.repository";
import { DocumentRepository } from "~/documents/database/document.repository";
import { DOCUMENTS_DB } from "~/documents/database/document.tables";
import { DocumentsService } from "~/documents/documents.service";
import { GetDocumentSettingsQueryHandler } from "~/documents/queries/get-document-settings/get-document-settings.query-handler";
import { ListTaskDocumentsQueryHandler } from "~/documents/queries/list-task-documents/list-task-documents.query-handler";
import { ReadDocumentQueryHandler } from "~/documents/queries/read-document/read-document.query-handler";

@Module({
  imports: [AccountsModule, BlobStoreModule],
  providers: [
    CoreDatabaseModule.provideTables(DOCUMENTS_DB),
    DocumentRepository,
    DocumentSettingsRepository,
    UploadDocumentCommandHandler,
    ListTaskDocumentsQueryHandler,
    ReadDocumentQueryHandler,
    GetDocumentSettingsQueryHandler,
    DocumentsService,
  ],
  exports: [DocumentsService],
})
export class DocumentsModule {}
