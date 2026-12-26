import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type { RunStatus } from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  LaneMerge,
  MergePhase,
  MergeReport,
} from "@repo/core/modules/flow/domain/flow/merge.types";

export interface MergeAgentState {
  status: RunStatus;
  held: boolean;
  chooses: boolean;
}

export interface MergePhaseProps {
  status: RunStatus;
  report: MergeReport | null;
  agent: MergeAgentState | null;
}

export class MergePhaseVO extends ValueObject<MergePhaseProps> {
  public phase(): MergePhase | null {
    const { status, report, agent } = this.props;
    if (status === "canceled") {
      return null;
    }
    const isFailed = (report?.failure ?? null) !== null;
    if (
      status === "failed" ||
      (isFailed && status !== "running") ||
      agent?.held === true
    ) {
      return "held";
    }
    if (report === null || isFailed) {
      return "checking";
    }
    if (
      agent !== null &&
      !agent.chooses &&
      (agent.status === "running" || agent.status === "waiting")
    ) {
      return "resolving";
    }
    return report.checked.some((lane) => lane.outcome === "conflict")
      ? "merging"
      : "done";
  }

  public lanes(): LaneMerge[] {
    return (this.props.report?.checked ?? []).map((checked) => {
      const conflict =
        checked.outcome === "conflict" ? checked : checked.conflict;
      return {
        lane: checked.lane,
        outcome: checked.outcome,
        paths: [...(conflict?.paths ?? [])],
        hunks: conflict?.hunks ?? 0,
        unmarked:
          conflict === null || checked.outcome === "left-out"
            ? []
            : conflict.unmarked.map(({ paths: _paths, ...shown }) => shown),
      };
    });
  }

  protected validate(): void {}
}
