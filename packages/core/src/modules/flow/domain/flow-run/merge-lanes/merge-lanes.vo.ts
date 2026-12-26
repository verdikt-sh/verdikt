import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type {
  LaneMergeOutcome,
  MergeFailure,
  MergeReport,
  ResolveTarget,
} from "@repo/core/modules/flow/domain/flow/merge.types";

type LaneInConflict = Extract<LaneMergeOutcome, { outcome: "conflict" }>;

const WITH_NO_MARKER: ReadonlySet<MergeFailure | null> = new Set([
  "conflict",
  "documents",
]);

export class MergeLanesVO extends ValueObject<MergeReport> {
  public onRetry(isResolving: boolean): MergeReport | null {
    const { checked, failure } = this.props;
    if (isResolving) {
      return { ...this.props, failure: null };
    }
    return checked.length === 0 || failure === null ? null : this.props;
  }

  public inConflict(): string | null {
    return this.conflict()?.lane ?? null;
  }

  public conflictPaths(): string[] {
    return this.conflict()?.paths ?? [];
  }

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

  private conflict(): LaneInConflict | null {
    const { checked, failure } = this.props;
    return WITH_NO_MARKER.has(failure)
      ? null
      : (checked.find((lane) => lane.outcome === "conflict") ?? null);
  }

  protected validate(): void {}
}
