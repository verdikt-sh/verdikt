import { Injectable } from "@nestjs/common";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type {
  ChooseStep,
  FlowProblem,
  OutputDeclaration,
  ScriptStep,
  SkillStep,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  JUDGE_CHOICE_OUTPUT,
  OUTCOME_OUTPUT,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import { hasConfirm } from "@repo/core/modules/flow/domain/flow/tool-step.types";
import { WORKFLOW_OUTPUT } from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import { textsOf } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";

export function declaredOf(
  step: Step | null | undefined,
): readonly Pick<OutputDeclaration, "key" | "secret">[] | null {
  if (step?.kind === "workflow") {
    return [{ key: WORKFLOW_OUTPUT, secret: false }];
  }
  return hasConfirm(step) ? step.outputs : null;
}

export function foreachOf(step: Step): string | null {
  return step.kind === "skill" ||
    step.kind === "script" ||
    step.kind === "tool" ||
    step.kind === "flow" ||
    step.kind === "workflow"
    ? step.foreach
    : null;
}

interface JoinWalk {
  joined: ReadonlyMap<string, number>;
  joins: (string | null)[];
  problem: FlowProblem | null;
}

export function argsOf(step: Step): string | null {
  if (step.kind === "skill") {
    return step.args;
  }
  if (step.kind === "choose") {
    return step.question;
  }
  if (step.kind === "tool") {
    return textsOf(step.given).join("\n");
  }
  return step.kind === "ask" ? step.question : null;
}

export function answersOf(
  step: Step,
  { steps, ids }: { steps: readonly Step[]; ids: readonly string[] },
): string[] | null {
  if (step.kind === "ask") {
    return [...step.fields.map(({ name }) => name), OUTCOME_OUTPUT];
  }
  if (step.kind !== "choose") {
    return null;
  }
  const variants = steps[ids.indexOf(step.variants)];
  const declared = declaredOf(variants) ?? [];
  return [...declared.map(({ key }) => key), OUTCOME_OUTPUT];
}

@Injectable()
export class FlowJoinDomainService {
  public problemOf(
    steps: readonly Step[],
    ids: readonly string[],
  ): FlowProblem | null {
    return this.chooseProblem(steps, ids) ?? this.laneProblem(steps, ids);
  }

  public joinsOf(
    steps: readonly Step[],
    ids: readonly string[],
  ): (string | null)[] {
    return this.walk(steps, ids).joins;
  }

  private laneProblem(
    steps: readonly Step[],
    ids: readonly string[],
  ): FlowProblem | null {
    const { joined, problem } = this.walk(steps, ids);
    if (problem !== null) {
      return problem;
    }
    for (const [index, step] of steps.entries()) {
      if (this.isOwn(step) && !joined.has(ids[index] ?? "")) {
        return this.problemAt(
          `Step ${String(index + 1)} has workspace: own, but no later step joins its lanes: add a merge: all step after it, or a choose: step that names it.`,
          { index, place: step.place },
        );
      }
    }
    return null;
  }

  private walk(steps: readonly Step[], ids: readonly string[]): JoinWalk {
    const joined = new Map<string, number>();
    const waiting: string[] = [];
    const joins: (string | null)[] = [];
    for (const [index, step] of steps.entries()) {
      joins.push(null);
      if (this.isOwn(step)) {
        waiting.push(ids[index] ?? "");
      }
      if (step.kind === "merge") {
        const own = waiting.findLast((id) => !joined.has(id)) ?? null;
        if (own === null) {
          const reason = `Step ${String(index + 1)} merges the lanes of a workspace: own step, but no step before it with workspace: own is left to join.`;
          return {
            joined,
            joins,
            problem: this.problemAt(reason, { index, place: step.place }),
          };
        }
        joined.set(own, index);
        joins[index] = own;
      }
      if (step.kind !== "choose") {
        continue;
      }
      const first = joined.get(step.variants) ?? null;
      if (first !== null && this.isOwn(steps[ids.indexOf(step.variants)])) {
        const reason = `Step ${String(index + 1)} joins the lanes of ${step.variants}, but step ${String(first + 1)} already joins them.`;
        return {
          joined,
          joins,
          problem: this.problemAt(reason, { index, place: step.place }),
        };
      }
      joined.set(step.variants, first ?? index);
    }
    return { joined, joins, problem: null };
  }

  private isOwn(step: Step | undefined): step is SkillStep | ScriptStep {
    return (
      (step?.kind === "skill" || step?.kind === "script") &&
      step.workspace === "own"
    );
  }

  private problemAt(
    reason: string,
    { index, place }: { index: number; place: ProblemPlace | null },
  ): FlowProblem {
    return { ...FlowProblemVO.ofStep(reason, index), place };
  }

  private chooseProblem(
    steps: readonly Step[],
    ids: readonly string[],
  ): FlowProblem | null {
    for (const [index, step] of steps.entries()) {
      if (step.kind !== "choose") {
        continue;
      }
      const reason = this.chooseReason(step, { index, steps, ids });
      if (reason !== null) {
        return { ...FlowProblemVO.ofStep(reason, index), place: step.place };
      }
    }
    return null;
  }

  private chooseReason(
    step: ChooseStep,
    {
      index,
      steps,
      ids,
    }: { index: number; steps: readonly Step[]; ids: readonly string[] },
  ): string | null {
    const at = `Step ${String(index + 1)} chooses`;
    const variants = ids.indexOf(step.variants);
    const target = steps[variants] ?? null;
    if (variants < 0 || variants >= index) {
      return `${at} among the variants of ${step.variants}, but no step before it has that id.`;
    }
    if (target === null || foreachOf(target) === null) {
      return `${at} among the variants of ${step.variants}, but that step has no foreach:, so it makes no variants.`;
    }
    if (step.judge === null) {
      return null;
    }
    const judge = ids.indexOf(step.judge.step);
    const judging = steps[judge] ?? null;
    if (judge < 0 || judge >= index || judging === null) {
      return `${at} with the pick of ${step.judge.step}, but no step before it has that id.`;
    }
    const key = step.judge.key ?? JUDGE_CHOICE_OUTPUT;
    const declared = declaredOf(judging);
    if (declared?.some((output) => output.key === key) !== true) {
      return `${at} with the pick of ${step.judge.step}, but that step declares no ${key} output.`;
    }
    return null;
  }
}
