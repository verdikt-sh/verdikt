import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type {
  RouteTarget,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export interface StepOrderProps {
  ids: readonly string[];
}

export interface StepEdge {
  answer: string | null;
  to: string | null;
}

export class StepOrderVO extends ValueObject<StepOrderProps> {
  public indexOf(target: RouteTarget, from: number): number | null {
    const { ids } = this.props;
    if (target.kind === "end") {
      return null;
    }
    if (target.kind === "below") {
      return from + 1 < ids.length ? from + 1 : null;
    }
    const index = ids.indexOf(target.id);
    return index === -1 ? null : index;
  }

  public idAt(index: number): string {
    return this.props.ids[index] ?? "";
  }

  public edgesFrom(index: number, route: StepRoute | null): StepEdge[] {
    const next = route?.next ?? null;
    const edges =
      next === null
        ? [{ answer: null, to: { kind: "below" } as const }]
        : next.kind === "jump"
          ? [{ answer: null, to: next.to }]
          : next.edges;
    return edges.map(({ answer, to }) => {
      const at = this.indexOf(to, index);
      return { answer, to: at === null ? null : (this.props.ids[at] ?? null) };
    });
  }

  protected validate(): void {
    return undefined;
  }
}
