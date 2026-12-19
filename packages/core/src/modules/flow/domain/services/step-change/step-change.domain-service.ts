import { Injectable } from "@nestjs/common";
import type { Step } from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  ChangedEdge,
  ComparedStep,
  FlowComparison,
} from "@repo/core/modules/flow/domain/services/step-change/step-change.types";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import {
  type StepEdge,
  StepOrderVO,
} from "@repo/core/modules/flow/domain/step-order/step-order.vo";

interface Side {
  ids: string[];
  edges: StepEdge[][];
}

interface Placed {
  index: number;
  step: Step;
  edges: StepEdge[];
}

function edgeKey({ answer, to }: StepEdge): string {
  return JSON.stringify([answer, to]);
}

function withoutPlaces(step: Step): {
  work: string;
  route: string;
} {
  if (step.kind === "unknown") {
    return { work: JSON.stringify(step), route: "null" };
  }
  const { place: _place, route, ...work } = step;
  if (route === null) {
    return { work: JSON.stringify(work), route: "null" };
  }
  const { place: _routePlace, ...written } = route;
  return { work: JSON.stringify(work), route: JSON.stringify(written) };
}

function marked(edges: StepEdge[], change: ChangedEdge["change"]) {
  return edges.map(({ answer, to }) => ({ answer, to, change }));
}

function linksBetween(before: StepEdge[], after: StepEdge[]): ChangedEdge[] {
  const was = new Set(before.map(edgeKey));
  const is = new Set(after.map(edgeKey));
  return [
    ...after.map(({ answer, to }) => ({
      answer,
      to,
      change: was.has(edgeKey({ answer, to }))
        ? ("same" as const)
        : ("added" as const),
    })),
    ...marked(
      before.filter((edge) => !is.has(edgeKey(edge))),
      "removed",
    ),
  ];
}

@Injectable()
export class StepChangeDomainService {
  public constructor(private readonly stepIds: StepIdDomainService) {}

  private sideOf(steps: readonly Step[]): Side {
    const ids = this.stepIds.idsOf(
      steps.map((step) => this.stepIds.sourceOf(step)),
    );
    const order = new StepOrderVO({ ids });
    return {
      ids,
      edges: steps.map((step, index) =>
        order.edgesFrom(index, step.kind === "unknown" ? null : step.route),
      ),
    };
  }

  private placedBy(steps: readonly Step[], side: Side): Map<string, Placed> {
    return new Map(
      steps.map((step, index) => [
        side.ids[index] ?? "",
        { index, step, edges: side.edges[index] ?? [] },
      ]),
    );
  }

  private compared(
    id: string,
    { was, is }: { was: Placed | undefined; is: Placed | undefined },
  ): ComparedStep | null {
    if (is === undefined) {
      return was === undefined
        ? null
        : {
            id,
            step: was.step,
            change: "removed",
            linkChanged: false,
            before: was.index,
            after: null,
            next: marked(was.edges, "removed"),
          };
    }
    if (was === undefined) {
      return {
        id,
        step: is.step,
        change: "added",
        linkChanged: false,
        before: null,
        after: is.index,
        next: marked(is.edges, "added"),
      };
    }
    const before = withoutPlaces(was.step);
    const after = withoutPlaces(is.step);
    return {
      id,
      step: is.step,
      change: before.work === after.work ? "same" : "changed",
      linkChanged: before.route !== after.route,
      before: was.index,
      after: is.index,
      next: linksBetween(was.edges, is.edges),
    };
  }

  private mergedIds(before: Side, after: Side): string[] {
    const present = new Set(after.ids);
    const removedAfter = new Map<string | null, string[]>();
    let anchor: string | null = null;
    for (const id of before.ids) {
      if (present.has(id)) {
        anchor = id;
      } else {
        removedAfter.set(anchor, [...(removedAfter.get(anchor) ?? []), id]);
      }
    }
    return [
      ...(removedAfter.get(null) ?? []),
      ...after.ids.flatMap((id) => [id, ...(removedAfter.get(id) ?? [])]),
    ];
  }

  public between({
    before,
    after,
  }: {
    before: readonly Step[];
    after: readonly Step[];
  }): FlowComparison {
    const beforeSide = this.sideOf(before);
    const afterSide = this.sideOf(after);
    const was = this.placedBy(before, beforeSide);
    const is = this.placedBy(after, afterSide);
    const steps = this.mergedIds(beforeSide, afterSide).flatMap((id) => {
      const step = this.compared(id, { was: was.get(id), is: is.get(id) });
      return step === null ? [] : [step];
    });
    return {
      steps,
      count: {
        added: steps.filter(({ change }) => change === "added").length,
        changed: steps.filter(({ change }) => change === "changed").length,
        removed: steps.filter(({ change }) => change === "removed").length,
        linksChanged: steps.filter(({ linkChanged }) => linkChanged).length,
      },
    };
  }
}
