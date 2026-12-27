import type {
  ChangeCount,
  ChangedEdge,
  StepChange,
} from "@repo/core/modules/flow/domain/services/step-change/step-change.types";
import type { FlowStepResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type { ScriptDiff } from "@repo/core/modules/trust/trust.service";

export interface ChangedStepResponseDto extends Omit<
  FlowStepResponseDto,
  "next"
> {
  change: StepChange;
  linkChanged: boolean;
  next: ChangedEdge[];
  diff: ScriptDiff;
}

export type ToolTrustChange = "added" | "removed";

export interface FlowComparisonResponseDto {
  trustTools: ToolTrustChange | null;
  steps: ChangedStepResponseDto[];
  count: ChangeCount;
}

export interface FlowChangesResponseDto {
  baseRef: string | null;
  base: FlowComparisonResponseDto | null;
  sinceRequest: FlowComparisonResponseDto | null;
}
