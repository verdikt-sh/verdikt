import { Module } from "@nestjs/common";
import { CoreCommentModule } from "@repo/core/modules/comment/comment.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  ARCHIVE_WRITER_PORT,
  type ArchiveWriterPort,
} from "@repo/core/modules/export/adapters/archive-writer/archive-writer.port";
import { InMemoryArchiveWriterAdapter } from "@repo/core/modules/export/adapters/archive-writer/in-memory-archive-writer.adapter";
import { YazlClient } from "@repo/core/modules/export/adapters/archive-writer/yazl.client";
import { ZipArchiveWriterAdapter } from "@repo/core/modules/export/adapters/archive-writer/zip-archive-writer.adapter";
import { ExportWorkCommandHandler } from "@repo/core/modules/export/commands/export-work/export-work.command-handler";
import { RevealExportCommandHandler } from "@repo/core/modules/export/commands/reveal-export/reveal-export.command-handler";
import { ExportManifestDomainService } from "@repo/core/modules/export/domain/services/export-manifest/export-manifest.domain-service";
import { ExportNameDomainService } from "@repo/core/modules/export/domain/services/export-name/export-name.domain-service";
import { ExportService } from "@repo/core/modules/export/export.service";
import { CoreOpenInModule } from "@repo/core/modules/open-in/open-in.module";
import { CoreShareableDocumentModule } from "@repo/core/modules/shareable-document/shareable-document.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreTaskModule,
    CoreShareableDocumentModule,
    CoreCommentModule,
    CoreOpenInModule,
    CoreWorktreeModule,
  ],
  providers: [
    {
      provide: ARCHIVE_WRITER_PORT,
      useFactory: (
        config: CoreConfigService,
        names: ExportNameDomainService,
      ): ArchiveWriterPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryArchiveWriterAdapter(names)
          : new ZipArchiveWriterAdapter(new YazlClient(), names),
      inject: [CoreConfigService, ExportNameDomainService],
    },
    ExportManifestDomainService,
    ExportNameDomainService,
    ExportService,
    ExportWorkCommandHandler,
    RevealExportCommandHandler,
  ],
})
export class CoreExportModule {}
