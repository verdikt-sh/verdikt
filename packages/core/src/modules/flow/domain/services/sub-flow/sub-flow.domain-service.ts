import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  Flow,
  FlowProblem,
  FlowSnapshot,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { OutsideValues } from "@repo/core/modules/flow/domain/flow/outside-values.types";
import type {
  FlowStep,
  FrozenFlow,
  SnapshotFlowStep,
} from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import type {
  ReferenceValues,
  StepArgument,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.types";

export interface ChildRunStart {
  runId: string;
  seq: number;
  attempt: number;
}

export interface SubFlowCheck {
  flow: Flow;
  offered: readonly Flow[];
}

export interface FrozenCall {
  id: string;
  subFlows: ReadonlyMap<string, FrozenFlow>;
}

export interface SubFlowCall {
  step: FlowStep;
  offered: readonly Flow[];
}

export interface ArgumentSources {
  snapshot: Pick<
    FlowSnapshot,
    "argument" | "argumentSecret" | "inputs" | "steps"
  >;
  values: Omit<ReferenceValues, "masked" | "inputs">;
}

@Injectable()
export class SubFlowDomainService {
  public constructor(private readonly references: FlowReferenceDomainService) {}

  public argumentOf(
    step: Pick<SnapshotFlowStep, "id" | "argument">,
    { snapshot, values }: ArgumentSources,
  ): StepArgument {
    if (step.argument === null) {
      return { given: snapshot.argument, secret: snapshot.argumentSecret };
    }
    return this.references.argumentOf(
      { stepId: step.id, text: step.argument },
      { snapshot, values },
    );
  }

  public outsideArgument(
    { argument, foreach }: Pick<SnapshotFlowStep, "argument" | "foreach">,
    { outside }: Pick<FlowSnapshot, "outside">,
  ): OutsideValues | null {
    const readsItem = this.references
      .referencesOf(argument ?? "")
      .some(({ ref }) => ref?.kind === "item");
    const isOutside =
      argument === null
        ? outside?.launchText === true
        : this.references.readsOutside(argument, outside) ||
          (readsItem && this.references.readsOutside(foreach ?? "", outside));
    return isOutside ? { inputs: [], launchText: true } : null;
  }

  public childOf(
    { runId, step }: { runId: string; step: StepRunEntity | null },
    children: readonly FlowRunAggregate[],
  ): FlowRunAggregate | null {
    if (step === null) {
      return null;
    }
    return children.reduce<FlowRunAggregate | null>((latest, child) => {
      const parent = child.parent();
      if (
        parent?.runId !== runId ||
        parent.seq !== step.seq ||
        step.rerunAfter(child.startedAt)
      ) {
        return latest;
      }
      return latest === null || this.startsAfter(child, latest)
        ? child
        : latest;
    }, null);
  }

  public startedBy(
    child: FlowRunAggregate,
    runs: readonly FlowRunAggregate[],
  ): ChildRunStart | null {
    const parent = child.parent();
    const step =
      runs.find(({ id }) => id === parent?.runId)?.stepAt(parent?.seq ?? 0) ??
      null;
    if (parent === null || step === null) {
      return null;
    }
    const attempt = step.rerunAfter(child.startedAt)
      ? step.earlier.findLast(({ startedAt }) => startedAt <= child.startedAt)
          ?.attempt
      : step.attempt;
    return { runId: parent.runId, seq: parent.seq, attempt: attempt ?? 0 };
  }

  private startsAfter(one: FlowRunAggregate, other: FlowRunAggregate): boolean {
    const at = one.startedAt.getTime();
    const otherAt = other.startedAt.getTime();
    return at > otherAt || (at === otherAt && one.id > other.id);
  }

  public calleeOf({ step, offered }: SubFlowCall): Flow | null {
    return offered.find((flow) => flow.ref.name === step.flow) ?? null;
  }

  public snapshotOf(
    step: FlowStep,
    { id, subFlows }: FrozenCall,
  ): Omit<SnapshotFlowStep, "variantStep"> {
    const flow = subFlows.get(step.flow);
    if (flow === undefined) {
      throw new ArgumentInvalidException(
        `the flow /${step.flow} a step runs was not read at its launch`,
      );
    }
    const route = step.route;
    return {
      kind: "flow",
      id,
      flow,
      argument: step.argument,
      transition: "goes-on",
      foreach: step.foreach,
      outputs: null,
      route:
        route === null
          ? null
          : { answer: route.answer, next: route.next, max: route.max },
      notify: null,
    };
  }

  public problemOf({ flow, offered }: SubFlowCheck): FlowProblem | null {
    for (const [index, step] of (flow.definition?.steps ?? []).entries()) {
      if (step.kind === "flow") {
        const reason = this.reasonOf({ flow, step, offered });
        if (reason !== null) {
          return {
            ...FlowProblemVO.ofStep(
              `Step ${String(index + 1)} runs /${step.flow}, ${reason}.`,
              index,
            ),
            place: step.place,
          };
        }
      }
    }
    return null;
  }

  private reasonOf({
    flow,
    step,
    offered,
  }: SubFlowCall & { flow: Flow }): string | null {
    if (step.flow === flow.ref.name) {
      return "the flow it is in";
    }
    const callee = this.calleeOf({ step, offered });
    if (callee === null) {
      return "a flow this repo does not have";
    }
    if (callee.problem !== null) {
      const summary = new FlowProblemVO(callee.problem).summary();
      return `which has a problem: ${summary.replace(/\.$/u, "")}`;
    }
    const nested = (callee.definition?.steps ?? []).findIndex(
      (calleeStep) => calleeStep.kind === "flow",
    );
    if (nested !== -1) {
      return `which runs another flow at its step ${String(nested + 1)}; a sub-flow cannot run one`;
    }
    const asked =
      callee.definition?.inputs.find(({ types }) => types.includes("skill")) ??
      null;
    return asked === null
      ? null
      : `which asks for a skill with its input "${asked.name}"; a sub-flow cannot ask for one`;
  }
}
