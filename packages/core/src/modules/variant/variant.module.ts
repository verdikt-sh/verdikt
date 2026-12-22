import { Module } from "@nestjs/common";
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
import { VariantPlaceDomainService } from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { GetVariantChangesQueryHandler } from "@repo/core/modules/variant/queries/get-variant-changes/get-variant-changes.query-handler";
import { GetVariantCompareQueryHandler } from "@repo/core/modules/variant/queries/get-variant-compare/get-variant-compare.query-handler";
import { GetVariantFileDiffQueryHandler } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.query-handler";
import { LaneMergeService } from "@repo/core/modules/variant/services/lane-merge/lane-merge.service";
import { LaneWorkspaceService } from "@repo/core/modules/variant/services/lane-workspace/lane-workspace.service";
import { VariantArtifactsService } from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import { VariantViewService } from "@repo/core/modules/variant/services/variant-view/variant-view.service";
import { VariantWorkService } from "@repo/core/modules/variant/services/variant-work/variant-work.service";
import { VariantWorkspaceService } from "@repo/core/modules/variant/services/variant-workspace/variant-workspace.service";
import { VariantService } from "@repo/core/modules/variant/variant.service";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [CoreFlowModule, CoreGitModule, CoreTrustModule, CoreWorktreeModule],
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
    VariantArtifactsService,
    VariantWorkspaceService,
    VariantWorkService,
    LaneMergeService,
    LaneWorkspaceService,
    VariantViewService,
    GetVariantChangesQueryHandler,
    GetVariantFileDiffQueryHandler,
    GetVariantCompareQueryHandler,
    VariantService,
  ],
  exports: [VariantService],
})
export class CoreVariantModule {}
