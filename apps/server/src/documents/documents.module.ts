import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { BLOB_STORE_PORT } from "~/documents/adapters/blob-store/blob-store.port";
import { DiskBlobStoreAdapter } from "~/documents/adapters/blob-store/disk-blob-store.adapter";
import { UploadDocumentCommandHandler } from "~/documents/commands/upload-document/upload-document.command-handler";
import { DocumentSettingsRepository } from "~/documents/database/document-settings.repository";
import { DocumentRepository } from "~/documents/database/document.repository";
import { DOCUMENTS_DB } from "~/documents/database/document.tables";
import { DocumentsService } from "~/documents/documents.service";
import { GetDocumentSettingsQueryHandler } from "~/documents/queries/get-document-settings/get-document-settings.query-handler";
import { ListTaskDocumentsQueryHandler } from "~/documents/queries/list-task-documents/list-task-documents.query-handler";
import { ReadDocumentQueryHandler } from "~/documents/queries/read-document/read-document.query-handler";

@Module({
  imports: [AccountsModule],
  providers: [
    CoreDatabaseModule.provideTables(DOCUMENTS_DB),
    DocumentRepository,
    DocumentSettingsRepository,
    UploadDocumentCommandHandler,
    ListTaskDocumentsQueryHandler,
    ReadDocumentQueryHandler,
    GetDocumentSettingsQueryHandler,
    {
      provide: DiskBlobStoreAdapter,
      useFactory: (config: CoreConfigService) =>
        new DiskBlobStoreAdapter({ root: config.getBlobDir() }),
      inject: [CoreConfigService],
    },
    { provide: BLOB_STORE_PORT, useExisting: DiskBlobStoreAdapter },
    DocumentsService,
  ],
  exports: [DocumentsService],
})
export class DocumentsModule {}
