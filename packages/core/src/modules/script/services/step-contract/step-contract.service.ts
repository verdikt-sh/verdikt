import { Injectable } from "@nestjs/common";
import type { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { VariantService } from "@repo/core/modules/variant/variant.service";
import type { WorktreePlace } from "@repo/core/modules/worktree/worktree.service";

type StepStart = FlowScriptStepStartedEvent["props"];

@Injectable()
export class StepContractService {
  public constructor(private readonly variants: VariantService) {}

  public environmentOf(
    { runKey, stepId, variant, taskId }: StepStart,
    place: WorktreePlace,
  ): Record<string, string> {
    return {
      ...(runKey === null ? {} : { VERDIKT_RUN: runKey }),
      VERDIKT_STEP: stepId,
      VERDIKT_VARIANT: variant?.label ?? "",
      ...(variant === null
        ? {}
        : {
            VERDIKT_ARTIFACTS_DIR: this.variants.artifactsFolderOf({
              worktree: place.path,
              taskId,
              place: variant,
            }),
          }),
    };
  }
}
