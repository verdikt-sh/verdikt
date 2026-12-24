import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type {
  LaneMergeOutcome,
  ResolveTarget,
} from "@repo/core/modules/flow/domain/flow/merge.types";

export interface MergeLanesProps {
  checked: readonly LaneMergeOutcome[];
}

export class MergeLanesVO extends ValueObject<MergeLanesProps> {
  public resolveTarget(): ResolveTarget {
    const lane = this.props.checked[0] ?? null;
    if (lane === null) {
      return { kind: "review" };
    }
    return lane.outcome === "conflict"
      ? {
          kind: "resolve",
          lane: lane.lane,
          paths: lane.paths,
          hunks: lane.hunks,
        }
      : { kind: "resolve", lane: lane.lane, paths: [], hunks: 0 };
  }

  protected validate(): void {}
}
