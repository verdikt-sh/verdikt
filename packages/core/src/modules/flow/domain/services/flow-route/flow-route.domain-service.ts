import { Injectable } from "@nestjs/common";
import {
  type DefinedRoute,
  type RouteTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import { StepOrderVO } from "@repo/core/modules/flow/domain/step-order/step-order.vo";

export interface RoutedStep {
  id: string;
  place: ProblemPlace | null;
  route: DefinedRoute | null;
  outputs: readonly string[];
}

export interface RouteProblem {
  step: number;
  reason: string;
  place: ProblemPlace | null;
}

function targetsOf(route: DefinedRoute | null): RouteTarget[] {
  if (route === null) {
    return [{ kind: "below" }];
  }
  return route.next.kind === "jump"
    ? [route.next.to]
    : route.next.edges.map((edge) => edge.to);
}

function stepName(index: number): string {
  return `Step ${String(index + 1)}`;
}

@Injectable()
export class FlowRouteDomainService {
  public problem(steps: readonly RoutedStep[]): RouteProblem | null {
    const indexOf = new Map(steps.map((step, index) => [step.id, index]));
    for (const [index, step] of steps.entries()) {
      const reason = this.reasonOf(step, { index, indexOf, steps });
      if (reason !== null) {
        return { step: index, reason, place: step.route?.place ?? null };
      }
    }
    const reached = this.reached(steps);
    const unreached = steps.findIndex((_, index) => !reached.has(index));
    if (unreached === -1) {
      return null;
    }
    return {
      step: unreached,
      reason: `${stepName(unreached)} is never reached: no step goes to it.`,
      place: steps[unreached]?.place ?? null,
    };
  }

  public before(steps: readonly RoutedStep[]): Set<number>[] {
    const order = new StepOrderVO({ ids: steps.map((step) => step.id) });
    const before = steps.map(() => new Set<number>());
    for (const [from, step] of steps.entries()) {
      for (const target of targetsOf(step.route)) {
        const to = order.indexOf(target, from);
        if (to !== null) {
          before[to]?.add(from);
        }
      }
    }
    return before;
  }

  private reasonOf(
    { route }: RoutedStep,
    {
      index,
      indexOf,
      steps,
    }: {
      index: number;
      indexOf: ReadonlyMap<string, number>;
      steps: readonly RoutedStep[];
    },
  ): string | null {
    if (route === null) {
      return null;
    }
    const at = stepName(index);
    let back = false;
    for (const target of targetsOf(route)) {
      if (target.kind !== "step") {
        continue;
      }
      const to = indexOf.get(target.id);
      if (to === undefined) {
        return `${at} goes to "${target.id}", a step the flow does not have.`;
      }
      back ||= to <= index;
    }
    if (back && route.max === null) {
      return `${at} goes back to an earlier step with no max:; a step that goes back says how many rounds it may.`;
    }
    if (!back && route.max !== null) {
      return `${at} has max: but goes back to no step.`;
    }
    if (route.answer === null) {
      return null;
    }
    if (route.next.kind === "jump") {
      return `${at} has answer: but its next: is a single step; answer: picks a row of a next: table.`;
    }
    const of = indexOf.get(route.answer.step);
    const written = `\${{ steps.${route.answer.step}.outputs.${route.answer.key} }}`;
    if (of === undefined) {
      return `${at} answers with ${written}, but the flow has no step "${route.answer.step}".`;
    }
    if (of > index) {
      return `${at} answers with ${written}, but step "${route.answer.step}" runs after this one.`;
    }
    return steps[of]?.outputs.includes(route.answer.key) === true
      ? null
      : `${at} answers with ${written}, but step "${route.answer.step}" declares no output "${route.answer.key}".`;
  }

  private reached(steps: readonly RoutedStep[]): Set<number> {
    const order = new StepOrderVO({ ids: steps.map((step) => step.id) });
    const reached = new Set<number>();
    const queue = steps.length === 0 ? [] : [0];
    for (let from = queue.shift(); from !== undefined; from = queue.shift()) {
      if (reached.has(from)) {
        continue;
      }
      reached.add(from);
      for (const target of targetsOf(steps[from]?.route ?? null)) {
        const to = order.indexOf(target, from);
        if (to !== null) {
          queue.push(to);
        }
      }
    }
    return reached;
  }
}
