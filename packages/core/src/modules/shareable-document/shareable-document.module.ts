import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { DocumentRepository } from "@repo/core/modules/shareable-document/database/document/document.repository";
import { DOCUMENT_REPOSITORY } from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import { SHAREABLE_DOCUMENT_DB } from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { DocumentSharingQueryHandler } from "@repo/core/modules/shareable-document/queries/document-sharing/document-sharing.query-handler";
import { DocumentFactsService } from "@repo/core/modules/shareable-document/services/document-facts/document-facts.service";
import { DocumentFilesService } from "@repo/core/modules/shareable-document/services/document-files/document-files.service";
import { DocumentOutboxService } from "@repo/core/modules/shareable-document/services/document-outbox/document-outbox.service";
import { DocumentOwnerService } from "@repo/core/modules/shareable-document/services/document-owner/document-owner.service";
import { DocumentScanService } from "@repo/core/modules/shareable-document/services/document-scan/document-scan.service";
import { DocumentSettingsService } from "@repo/core/modules/shareable-document/services/document-settings/document-settings.service";
import { DocumentSharingService } from "@repo/core/modules/shareable-document/services/document-sharing/document-sharing.service";
import { DocumentSourceService } from "@repo/core/modules/shareable-document/services/document-source/document-source.service";
import { DocumentSyncOutboxesService } from "@repo/core/modules/shareable-document/services/document-sync-outboxes/document-sync-outboxes.service";
import { DocumentTooLargeService } from "@repo/core/modules/shareable-document/services/document-too-large/document-too-large.service";
import { ShareableContentService } from "@repo/core/modules/shareable-document/services/shareable-content/shareable-content.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreDocumentModule,
    CoreWorktreeModule,
    CoreTaskModule,
    CorePreferenceModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(SHAREABLE_DOCUMENT_DB),
    { provide: DOCUMENT_REPOSITORY, useClass: DocumentRepository },
    ShareableContentService,
    DocumentFilesService,
    DocumentSettingsService,
    DocumentSharingService,
    DocumentFactsService,
    DocumentOutboxService,
    DocumentSourceService,
    DocumentOwnerService,
    DocumentTooLargeService,
    DocumentScanService,
    DocumentSyncOutboxesService,
    ShareableDocumentService,
    DocumentSharingQueryHandler,
  ],
  exports: [ShareableDocumentService],
})
export class CoreShareableDocumentModule {}
