import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import {
  type LanePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";
import { absoluteVariantDirOf } from "@repo/sdk/variant-path";

@Injectable()
export class FlowStepEnvironmentService {
  public constructor(private readonly worktrees: WorktreeService) {}

  public async of(
    run: FlowRunAggregate,
    { seq, lane }: { seq: number; lane: LanePlace | null },
  ): Promise<Record<string, string>> {
    const variant = run.variantOf(seq);
    const worktree =
      variant === null
        ? null
        : (lane?.path ??
          (await this.worktrees.placeOf(run.taskId))?.path ??
          null);
    return {
      ...(run.key === null ? {} : { VERDIKT_RUN: run.key }),
      VERDIKT_STEP: run.path().snapshotStep(seq)?.id ?? "",
      VERDIKT_VARIANT: variant?.label ?? "",
      ...(variant === null || worktree === null
        ? {}
        : {
            VERDIKT_ARTIFACTS_DIR: absoluteVariantDirOf(worktree, variant),
          }),
    };
  }
}
