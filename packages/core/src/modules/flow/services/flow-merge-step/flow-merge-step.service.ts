import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import {
  RESOLVE_DONE_INSTRUCTION,
  resolvePromptOf,
  REVIEW_DONE_INSTRUCTION,
  reviewPromptOf,
} from "@repo/core/modules/flow/domain/flow/flow-instructions.catalog";
import type { StepStart } from "@repo/core/modules/session/session.service";
import { TASK_AGENT } from "@repo/core/modules/session/session.service";

@Injectable()
export class FlowMergeStepService {
  public startOf(run: FlowRunAggregate, seq: number): StepStart | null {
    const target = run.resolvesAt(seq);
    const step = run.path().snapshotStep(seq);
    if (target === null || step?.kind !== "merge") {
      return null;
    }
    const { model, effort } = step.resolve;
    const review = target.kind === "review";
    return {
      seq,
      title: null,
      prompt: review
        ? reviewPromptOf(run.mergeStartOf(seq))
        : resolvePromptOf(target),
      agent: TASK_AGENT,
      model,
      effort,
      instruction: review ? REVIEW_DONE_INSTRUCTION : RESOLVE_DONE_INSTRUCTION,
      conversation: { kind: "new" },
      environment: {},
    };
  }
}
