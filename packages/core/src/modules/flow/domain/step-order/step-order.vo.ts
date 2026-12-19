import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type { RouteTarget } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface StepOrderProps {
  ids: readonly string[];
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

  protected validate(): void {
    return undefined;
  }
}
