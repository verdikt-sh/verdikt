import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { MergeChoiceVO } from "@repo/core/modules/flow/domain/flow-run/merge-choice/merge-choice.vo";
import {
  type MergeAgentState,
  MergePhaseVO,
} from "@repo/core/modules/flow/domain/flow-run/merge-phase/merge-phase.vo";
import type { StepStatus } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  SnapshotChooseStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  ResolvePolicy,
  SnapshotMergeStep,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import type {
  FlowRunChooseStepView,
  FlowRunMergeStepView,
  RunMergeView,
  StepAgentView,
  StepJoin,
  SubStepView,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import type { AgentName } from "@repo/core/modules/session/session.service";

interface MergeAgentRead extends MergeAgentState {
  seq: number;
  sessionId: string | null;
  review: boolean;
  paths: string[];
  hunks: number;
}

interface MergeViewInput {
  step: StepRunEntity;
  doesOf: (next: SnapshotStep) => string;
}

@Injectable()
export class FlowRunMergeViewService {
  public constructor(private readonly agents: StepAgentDomainService) {}

  public resolvingAgentOf(
    run: FlowRunAggregate,
    step: StepRunEntity,
  ): AgentName | null {
    const policy = this.resolvePolicyOf(run, step.seq);
    return step.resolveTarget() === null || policy === null
      ? null
      : this.agents.agentOf(policy.agent);
  }

  public joinViewOf(
    step: SnapshotChooseStep | SnapshotMergeStep,
    { status, round }: { status: StepStatus; round: number },
  ): FlowRunChooseStepView | FlowRunMergeStepView {
    return step.kind === "choose"
      ? {
          kind: "choose",
          id: step.id,
          question: step.question,
          variants: step.variants,
          transition: "goes-on",
          status,
          round,
        }
      : { kind: "merge", id: step.id, transition: "goes-on", status, round };
  }

  public viewsOf(
    run: FlowRunAggregate,
    input: MergeViewInput,
  ): Pick<SubStepView, "join" | "merge" | "resolving"> {
    return {
      join: this.joinOf(run, input.step),
      merge: this.mergeViewOf(run, input),
      resolving: this.resolvingOf(run, input.step),
    };
  }

  private joinOf(run: FlowRunAggregate, step: StepRunEntity): StepJoin | null {
    if (run.variantListAt(step.seq) === null) {
      return null;
    }
    return run.snapshot.steps.some(
      (one) => one.kind === "merge" && one.joins === step.stepId,
    )
      ? "all"
      : "winner";
  }

  private resolvePolicyOf(
    run: FlowRunAggregate,
    seq: number,
  ): ResolvePolicy | null {
    const step = run.path().snapshotStep(seq);
    return step?.kind === "merge" ? step.resolve : null;
  }

  private resolvingOf(
    run: FlowRunAggregate,
    step: StepRunEntity,
  ): StepAgentView | null {
    const target = step.resolveTarget();
    const policy = this.resolvePolicyOf(run, step.seq);
    return target === null || policy === null
      ? null
      : {
          does:
            target.kind === "review"
              ? "review merge"
              : `resolve ${target.paths.join(", ")}`,
          model: policy.model,
          effort: policy.effort,
        };
  }

  private mergeAgentOf(
    run: FlowRunAggregate,
    step: StepRunEntity,
  ): MergeAgentRead | null {
    const child =
      run.steps.findLast(
        (one) => one.parentSeq === step.seq && one.resolveTarget() !== null,
      ) ?? null;
    const target = child?.resolveTarget() ?? null;
    return child === null || target === null
      ? null
      : {
          seq: child.seq,
          sessionId: child.sessionId,
          status: child.status,
          held: child.isHeld(),
          chooses: MergeChoiceVO.of(child).hasNoSession(),
          review: target.kind === "review",
          paths: target.kind === "review" ? [] : [...target.paths],
          hunks: target.kind === "review" ? 0 : target.hunks,
        };
  }

  private mergeViewOf(
    run: FlowRunAggregate,
    { step, doesOf }: MergeViewInput,
  ): RunMergeView | null {
    const index = run.path().indexAt(step.seq);
    const policy = this.resolvePolicyOf(run, step.seq);
    if (index === null || policy === null || step.parentSeq !== null) {
      return null;
    }
    const agent = this.mergeAgentOf(run, step);
    const merge = new MergePhaseVO({
      status: step.status,
      report: step.merge,
      agent,
    });
    const phase = merge.phase();
    const next = run.snapshot.steps[index + 1] ?? null;
    const held =
      agent?.held === true
        ? (run.stepAt(agent.seq)?.merge?.failure ?? null)
        : null;
    return phase === null
      ? null
      : {
          phase,
          lanes: merge.lanes(),
          next: next === null ? null : { id: next.id, does: doesOf(next) },
          failure: phase === "held" ? (step.merge?.failure ?? held) : null,
          resolve: {
            agent: this.agents.otherThanTask(policy.agent),
            model: policy.model,
            effort: policy.effort,
            always: policy.always,
          },
          agent:
            agent === null || agent.chooses
              ? null
              : {
                  seq: agent.seq,
                  sessionId: agent.sessionId,
                  review: agent.review,
                  paths: agent.paths,
                  hunks: agent.hunks,
                  runsOnce: this.agents.runsOnce(policy.agent),
                },
        };
  }
}
