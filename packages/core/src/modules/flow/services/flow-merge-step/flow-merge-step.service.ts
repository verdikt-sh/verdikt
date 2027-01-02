import { Injectable } from "@nestjs/common";
import { titleOf } from "@repo/core/libs/text/title";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import {
  RESOLVE_DONE_INSTRUCTION,
  resolvePromptOf,
  REVIEW_DONE_INSTRUCTION,
  reviewPromptOf,
} from "@repo/core/modules/flow/domain/flow/flow-instructions.catalog";
import type { ResolveTarget } from "@repo/core/modules/flow/domain/flow/merge.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import {
  markerOf,
  PromptDataDomainService,
} from "@repo/core/modules/flow/domain/services/prompt-data/prompt-data.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import type { StepStart } from "@repo/core/modules/session/session.service";

@Injectable()
export class FlowMergeStepService {
  public constructor(
    private readonly agents: StepAgentDomainService,
    private readonly references: FlowReferenceDomainService,
    private readonly promptData: PromptDataDomainService,
  ) {}

  public startOf(run: FlowRunAggregate, seq: number): StepStart | null {
    const target = run.resolvesAt(seq);
    const step = run.path().snapshotStep(seq);
    if (target === null || step?.kind !== "merge") {
      return null;
    }
    const { agent, model, effort } = step.resolve;
    const review = target.kind === "review";
    return {
      seq,
      ...(target.kind === "review"
        ? { title: null, prompt: reviewPromptOf(run.mergeStartOf(seq)) }
        : this.resolveOf(target, { lanes: step.joins, run })),
      agent: this.agents.agentOf(agent),
      model,
      effort,
      instruction: review ? REVIEW_DONE_INSTRUCTION : RESOLVE_DONE_INSTRUCTION,
      conversation: { kind: "new" },
      environment: {},
    };
  }

  private resolveOf(
    target: Extract<ResolveTarget, { kind: "resolve" }>,
    { lanes, run }: { lanes: string; run: FlowRunAggregate },
  ): Pick<StepStart, "title" | "prompt"> {
    const { steps, outside } = run.snapshot;
    const foreach = steps.find(({ id }) => id === lanes)?.foreach ?? "";
    const prompt = resolvePromptOf(target);
    if (!this.references.readsOutside(foreach, outside)) {
      return { title: null, prompt };
    }
    const lane = { step: lanes, key: "lane", value: target.lane };
    return {
      title: titleOf(prompt),
      prompt: this.promptData.after({
        line: resolvePromptOf({ ...target, lane: markerOf(lane) }),
        data: [lane],
      }),
    };
  }
}
