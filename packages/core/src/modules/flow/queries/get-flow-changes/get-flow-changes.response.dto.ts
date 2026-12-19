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

export interface FlowComparisonResponseDto {
  steps: ChangedStepResponseDto[];
  count: ChangeCount;
}

export interface LastFlowChangeResponseDto {
  taskId: string;
  sessionId: string;
  askedAt: Date;
  comparison: FlowComparisonResponseDto | null;
}

export interface FlowChangesResponseDto {
  baseRef: string | null;
  base: FlowComparisonResponseDto | null;
  lastChange: LastFlowChangeResponseDto | null;
}
