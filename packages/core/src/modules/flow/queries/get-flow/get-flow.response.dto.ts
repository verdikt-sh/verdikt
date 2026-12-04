import type {
  FlowDefaults,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowSummaryResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import type { SessionEffort } from "@repo/core/modules/session/session.service";

export interface FlowStepResponseDto {
  skill: string;
  description: string | null;
  transition: Transition;
  model: string | null;
  effort: SessionEffort | null;
  problem: string | null;
}

export interface AllowedSkillResponseDto {
  name: string;
  description: string | null;
}

export interface FlowDetailResponseDto extends FlowSummaryResponseDto {
  editable: boolean;
  editUrl: string | null;
  label: string;
  path: string;
  defaults: FlowDefaults;
  steps: FlowStepResponseDto[];
  allowedSkills: AllowedSkillResponseDto[];
}
