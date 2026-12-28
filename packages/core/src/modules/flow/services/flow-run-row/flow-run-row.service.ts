import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { MergeChoiceVO } from "@repo/core/modules/flow/domain/flow-run/merge-choice/merge-choice.vo";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  ItemValue,
  SnapshotSkillStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import {
  FlowReferenceDomainService,
  MASK,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { FlowRunMergeViewService } from "@repo/core/modules/flow/services/flow-run-merge-view/flow-run-merge-view.service";
import type {
  LanedRun,
  OutputRefresher,
  RunVariantView,
  StepOutputView,
  SubStepView,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { FlowToolAskViewService } from "@repo/core/modules/flow/services/flow-tool-ask/flow-tool-ask-view.service";
import type { AgentName } from "@repo/core/modules/session/session.service";
import type { SkillVersion } from "@repo/core/modules/skill/skill.service";
import { variantDirOf, variantDocumentsOf } from "@repo/sdk/variant-path";

@Injectable()
export class FlowRunRowService {
  public constructor(
    private readonly references: FlowReferenceDomainService,
    private readonly resolution: FlowResolutionDomainService,
    private readonly overrides: ItemOverrideDomainService,
    private readonly merges: FlowRunMergeViewService,
    private readonly agents: StepAgentDomainService,
    private readonly toolAsks: FlowToolAskViewService,
  ) {}

  public agentOf(
    step: SnapshotStep | null | undefined,
    item: ItemValue | null = null,
  ): AgentName | null {
    if (step?.kind === "skill") {
      return this.agents.agentOf(this.overrides.applied(step, item).agent);
    }
    return runsInSession(step) ? this.agents.agentOf(step.agent) : null;
  }

  public skillVersionOf(
    { snapshot }: FlowRunAggregate,
    { step, item }: { step: SnapshotSkillStep; item: ItemValue | null },
  ): SkillVersion | null {
    const { skill } = this.overrides.applied(step, item);
    return snapshot.skillVersions.find((one) => one.skill === skill) ?? null;
  }

  public rowOf(
    { run, lanes }: LanedRun,
    step: StepRunEntity,
  ): SubStepView | null {
    const target = run.runs().targetAt(step.seq);
    if (
      target === null ||
      MergeChoiceVO.of(step).hasNoSession() ||
      (step.items !== null && !run.variantsNeverStarted(step.seq))
    ) {
      return null;
    }
    const list =
      step.parentSeq === null
        ? null
        : (run.stepAt(step.parentSeq)?.items ?? null);
    const played = run.path().snapshotStep(step.seq);
    return {
      seq: step.seq,
      stepId: step.stepId,
      round: step.round,
      looped: run.steps.some(
        (other) => other.stepId === step.stepId && other.round !== step.round,
      ),
      status: this.toolAsks.isAskedAt(run, step)
        ? "suspended"
        : (run.shownStatusOf(step.seq) ?? step.status),
      target,
      earlierSessionIds: step.earlier.flatMap(({ sessionId }) =>
        sessionId === null || sessionId === step.sessionId ? [] : [sessionId],
      ),
      kept: step.isKept(),
      agent:
        this.merges.resolvingAgentOf(run, step) ??
        this.agentOf(played, step.item?.value ?? null),
      workflow: played?.kind === "workflow" ? played.workflow : null,
      item:
        step.item === null
          ? null
          : {
              index: step.item.index,
              count: list?.length ?? 0,
              label: this.references.listsSecret(step.stepId, run.snapshot)
                ? MASK
                : this.references.labelOf(step.item.value),
            },
      variants: this.variantsOf({ run, lanes }, step.seq),
      keepFailure: this.failureOf(run, step),
      lane: lanes.laneOf(run, step),
      workspace: run.workspaceAt(step.seq),
      ...this.merges.viewsOf(run, {
        step,
        doesOf: (next) => this.resolution.doesOf(next),
      }),
    };
  }

  public outputsOf(step: SnapshotStep, play: StepRunEntity): StepOutputView[] {
    return (step.outputs ?? []).flatMap((declared) => {
      const value = play.outputs[declared.key] ?? null;
      return declared.secret || value === null || value === ""
        ? []
        : [
            {
              key: declared.key,
              value,
              type: declared.type,
              refresh: declared.refresh?.path ?? null,
              show: declared.show,
            },
          ];
    });
  }

  public refresherOf(
    run: FlowRunAggregate,
    { seq, key }: { seq: number; key: string },
  ): OutputRefresher | null {
    const play = run.stepAt(seq);
    const step = run.path().snapshotStep(seq);
    if (play === null || step === null) {
      return null;
    }
    const shown =
      this.outputsOf(step, play).find((output) => output.key === key) ?? null;
    const refresh =
      step.outputs?.find((output) => output.key === key)?.refresh ?? null;
    if (shown === null || refresh === null) {
      return null;
    }
    return { taskId: run.taskId, script: refresh, value: shown.value };
  }

  private failureOf(run: FlowRunAggregate, step: StepRunEntity): string | null {
    const last = run.steps.findLast(({ stepId }) => stepId === step.stepId);
    return run.keepsVariantStep(step.seq) ||
      (last === step && run.variantListAt(step.seq) === null)
      ? step.failure
      : null;
  }

  private variantsOf(
    { run, lanes }: LanedRun,
    seq: number,
  ): RunVariantView[] | null {
    const list = run.variantListAt(seq);
    const step = run.path().snapshotStep(seq);
    if (list === null || step === null) {
      return null;
    }
    const unstarted = run.variantsNeverStarted(seq)
      ? (run.stepAt(seq)?.failure ?? null)
      : null;
    return list.variants.map(({ value, place, played }, index) => {
      const label = this.references.labelOf(value);
      const started =
        step.kind === "skill" ? this.overrides.applied(step, value) : null;
      return {
        label,
        rank: index + 1,
        status: played?.status ?? null,
        kept:
          list.kept === null ? null : list.kept === label ? "kept" : "not-kept",
        skill: started?.skill ?? null,
        model: started?.model ?? null,
        dir: place === null ? null : variantDirOf(place),
        documents: place === null ? null : variantDocumentsOf(place),
        seq: played?.seq ?? null,
        budget: this.overrides.budgetOf(step, value),
        budgetReached: (played?.budgetReachedAt ?? null) !== null,
        failure: played?.failure ?? (index === 0 ? unstarted : null),
        worktree: lanes.worktreeOf(run.id, played),
      };
    });
  }
}
