import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type {
  ChosenVersion,
  LaneMergeOutcome,
  MergeFailure,
  MergeReport,
  ResolveTarget,
  UnmarkedConflict,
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
    const conflict = this.conflict();
    return conflict?.marked ?? conflict?.paths ?? [];
  }

  public waitingForAChoice(): UnmarkedConflict[] {
    return (this.conflict()?.unmarked ?? []).filter(
      ({ chosen }) => chosen === null,
    );
  }

  public openChoice(
    lane: string,
    { path, version }: { path: string; version: ChosenVersion },
  ): { before: string; conflict: UnmarkedConflict } | null {
    const inConflict = this.conflict();
    const conflict = this.waitingForAChoice().find((one) => one.path === path);
    if (inConflict?.lane !== lane || conflict === undefined) {
      return null;
    }
    const isOffered =
      version === "as-is"
        ? conflict.versions === null || conflict.edited
        : conflict.versions !== null;
    return isOffered ? { before: inConflict.before, conflict } : null;
  }

  public withConflictAt(
    path: string,
    change: Partial<Pick<UnmarkedConflict, "edited" | "chosen">>,
  ): MergeReport {
    return {
      ...this.props,
      checked: this.props.checked.map((lane) =>
        lane.outcome === "conflict"
          ? {
              ...lane,
              unmarked: lane.unmarked.map((conflict) =>
                conflict.path === path ? { ...conflict, ...change } : conflict,
              ),
            }
          : lane,
      ),
    };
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
          paths: lane.marked ?? lane.paths,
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
