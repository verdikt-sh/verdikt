import { Module } from "@nestjs/common";
import { CoreCommentModule } from "@repo/core/modules/comment/comment.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CoreGitModule } from "@repo/core/modules/git/git.module";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreTrustModule } from "@repo/core/modules/trust/trust.module";
import { InMemoryVariantDiskAdapter } from "@repo/core/modules/variant/adapters/variant-disk/in-memory-variant-disk.adapter";
import { NodeVariantDiskAdapter } from "@repo/core/modules/variant/adapters/variant-disk/node-variant-disk.adapter";
import {
  VARIANT_DISK_PORT,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import { ChooseVersionCommandHandler } from "@repo/core/modules/variant/commands/choose-version/choose-version.command-handler";
import { PutBackMergeCommandHandler } from "@repo/core/modules/variant/commands/put-back-merge/put-back-merge.command-handler";
import { ConflictMarkerDomainService } from "@repo/core/modules/variant/domain/services/conflict-marker/conflict-marker.domain-service";
import { DocumentNameDomainService } from "@repo/core/modules/variant/domain/services/document-name/document-name.domain-service";
import { VariantPlaceDomainService } from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { GetLeftConflictQueryHandler } from "@repo/core/modules/variant/queries/get-left-conflict/get-left-conflict.query-handler";
import { GetVariantFileDiffQueryHandler } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.query-handler";
import { GetVariantStepQueryHandler } from "@repo/core/modules/variant/queries/get-variant-step/get-variant-step.query-handler";
import { EarlierVersionService } from "@repo/core/modules/variant/services/earlier-version/earlier-version.service";
import { LaneMergeService } from "@repo/core/modules/variant/services/lane-merge/lane-merge.service";
import { LaneWorkspaceService } from "@repo/core/modules/variant/services/lane-workspace/lane-workspace.service";
import { LeftConflictService } from "@repo/core/modules/variant/services/left-conflict/left-conflict.service";
import { MergeChoiceService } from "@repo/core/modules/variant/services/merge-choice/merge-choice.service";
import { MergeNoteService } from "@repo/core/modules/variant/services/merge-note/merge-note.service";
import { UnmarkedConflictService } from "@repo/core/modules/variant/services/unmarked-conflict/unmarked-conflict.service";
import { VariantArtifactsService } from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import { VariantCarryService } from "@repo/core/modules/variant/services/variant-carry/variant-carry.service";
import { VariantDocumentsService } from "@repo/core/modules/variant/services/variant-documents/variant-documents.service";
import { VariantFolderDocumentService } from "@repo/core/modules/variant/services/variant-folder-document/variant-folder-document.service";
import { VariantViewService } from "@repo/core/modules/variant/services/variant-view/variant-view.service";
import { VariantWorkService } from "@repo/core/modules/variant/services/variant-work/variant-work.service";
import { VariantWorkspaceService } from "@repo/core/modules/variant/services/variant-workspace/variant-workspace.service";
import { VariantService } from "@repo/core/modules/variant/variant.service";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreCommentModule,
    CoreFlowModule,
    CoreGitModule,
    CoreTrustModule,
    CoreWorktreeModule,
  ],
  providers: [
    {
      provide: VARIANT_DISK_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
      ): VariantDiskPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryVariantDiskAdapter()
          : new NodeVariantDiskAdapter(processes),
      inject: [CoreConfigService, ProcessService],
    },
    VariantPlaceDomainService,
    DocumentNameDomainService,
    EarlierVersionService,
    VariantDocumentsService,
    ConflictMarkerDomainService,
    VariantArtifactsService,
    VariantWorkspaceService,
    VariantWorkService,
    VariantCarryService,
    MergeNoteService,
    LeftConflictService,
    UnmarkedConflictService,
    MergeChoiceService,
    LaneMergeService,
    LaneWorkspaceService,
    VariantViewService,
    VariantFolderDocumentService,
    GetVariantStepQueryHandler,
    GetLeftConflictQueryHandler,
    PutBackMergeCommandHandler,
    ChooseVersionCommandHandler,
    GetVariantFileDiffQueryHandler,
    VariantService,
  ],
  exports: [VariantService],
})
export class CoreVariantModule {}
