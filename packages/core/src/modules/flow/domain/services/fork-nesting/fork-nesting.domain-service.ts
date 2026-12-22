import { Injectable } from "@nestjs/common";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type { FlowProblem } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { StepWorkspace } from "@repo/core/modules/flow/domain/flow/variant.types";

export interface ForkNode {
  stepId: string;
  step: number;
  workspace: StepWorkspace;
  lanes: number | null;
  forks: ForkNode[];
}

export const MAX_LANE_WORKTREES = 6;

const MAX_LEVELS = 2;

function stepName(step: number): string {
  return `Step ${String(step + 1)}`;
}

@Injectable()
export class ForkNestingDomainService {
  public problemsOf(forks: readonly ForkNode[]): FlowProblem[] {
    return forks.flatMap((fork) => [
      ...this.nestingProblems(fork, { parent: null, level: 1 }),
      ...this.limitProblems(fork, fork.lanes ?? 1),
    ]);
  }

  public laneLimitOf(fork: ForkNode, lanes: number): FlowProblem | null {
    return this.limitProblems(fork, lanes)[0] ?? null;
  }

  private limitProblems(fork: ForkNode, lanes: number): FlowProblem[] {
    const worktrees = this.worktreesOf({ ...fork, lanes });
    return worktrees > MAX_LANE_WORKTREES
      ? [
          FlowProblemVO.ofStep(
            `${stepName(fork.step)} keeps ${String(worktrees)} lane worktrees at once, and a flow keeps at most ${String(MAX_LANE_WORKTREES)}: list fewer items or use workspace: shared.`,
            fork.step,
          ),
        ]
      : [];
  }

  private worktreesOf(fork: ForkNode): number {
    const inside = Math.max(
      0,
      ...fork.forks.map((child) => this.worktreesOf(child)),
    );
    return fork.workspace === "own" ? (fork.lanes ?? 1) * (1 + inside) : inside;
  }

  private nestingProblems(
    fork: ForkNode,
    { parent, level }: { parent: ForkNode | null; level: number },
  ): FlowProblem[] {
    const own =
      level > MAX_LEVELS
        ? `${stepName(fork.step)} forks a third level of items, and a flow forks at most two levels.`
        : parent?.workspace === "shared" && fork.workspace === "shared"
          ? `${stepName(fork.step)} runs shared items inside the shared items of ${stepName(parent.step).toLowerCase()}: give one of them workspace: own.`
          : null;
    return [
      ...(own === null ? [] : [FlowProblemVO.ofStep(own, fork.step)]),
      ...fork.forks.flatMap((child) =>
        this.nestingProblems(child, { parent: fork, level: level + 1 }),
      ),
    ];
  }
}
