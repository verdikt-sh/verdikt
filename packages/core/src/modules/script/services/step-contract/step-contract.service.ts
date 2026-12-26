import { Injectable } from "@nestjs/common";
import type { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { StepInputDomainService } from "@repo/core/modules/script/domain/services/step-input/step-input.domain-service";
import { FrozenScriptGateService } from "@repo/core/modules/script/services/frozen-script-gate/frozen-script-gate.service";
import { VariantService } from "@repo/core/modules/variant/variant.service";
import {
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

type StepStart = FlowScriptStepStartedEvent["props"];

@Injectable()
export class StepContractService {
  public constructor(
    private readonly variants: VariantService,
    private readonly gate: FrozenScriptGateService,
    private readonly stepInputs: StepInputDomainService,
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
  ) {}

  public async inputOf(step: StepStart, place: WorktreePlace): Promise<string> {
    const [repo, views] = await Promise.all([
      place.repoId === null ? null : this.repos.get(place.repoId),
      this.worktrees.forTasks([step.taskId]),
    ]);
    return JSON.stringify({
      inputs: this.stepInputs.inputsOf(step),
      steps: step.steps,
      task: {
        id: step.taskId,
        branch: views.get(step.taskId)?.branch ?? null,
        worktree: place.path,
        repo: repo?.name ?? null,
      },
      ...(step.item === null ? {} : { item: step.item }),
    });
  }

  public environmentOf(
    step: StepStart,
    place: WorktreePlace,
  ): Record<string, string> {
    const { runKey, stepId, variant, taskId, script } = step;
    return {
      VERDIKT_INPUT_ARGUMENTS: step.argument,
      VERDIKT_FLOW_DIR: this.gate.folderOf({ script, place: place.path }),
      VERDIKT_STEP_RUN_ID: `${step.runId}/${String(step.seq)}/${String(step.round)}`,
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
