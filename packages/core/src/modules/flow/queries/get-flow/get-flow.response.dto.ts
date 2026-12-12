import type {
  FlowDefaults,
  ProblemPlace,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowSummaryResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import type { SessionEffort } from "@repo/core/modules/session/session.service";

export interface FlowStepResponseDto {
  skill: string;
  args: string | null;
  description: string | null;
  transition: Transition;
  model: string | null;
  effort: SessionEffort | null;
  problem: string | null;
}

export interface FlowProblemDetailResponseDto {
  reason: string;
  files: string[];
  place: ProblemPlace | null;
}

export interface FlowAtBaseResponseDto {
  kind: "base";
  ref: string;
  commit: string;
}

export interface FlowInWorkingTreeResponseDto {
  kind: "working-tree";
}

export type FlowSourceResponseDto =
  | FlowAtBaseResponseDto
  | FlowInWorkingTreeResponseDto;

export interface FlowDetailResponseDto extends FlowSummaryResponseDto {
  editUrl: string | null;
  source: FlowSourceResponseDto | null;
  label: string;
  path: string;
  defaults: FlowDefaults;
  steps: FlowStepResponseDto[];
  problemDetail: FlowProblemDetailResponseDto | null;
}
