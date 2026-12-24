import type {
  FlowDefaults,
  InputType,
  ItemValue,
  Step,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LocalFileChange } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import type { Budget } from "@repo/core/modules/flow/domain/flow/variant.types";
import type { StepEdge } from "@repo/core/modules/flow/domain/step-order/step-order.vo";
import type { FlowSummaryResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import type { SessionEffort } from "@repo/core/modules/session/session.service";
import type { ScriptDiff } from "@repo/core/modules/trust/trust.service";

export interface FlowStepResponseDto {
  id: string;
  kind: Step["kind"];
  next: StepEdge[];
  skill: string;
  args: string | null;
  description: string | null;
  transition: Transition;
  model: string | null;
  effort: SessionEffort | null;
  problem: string | null;
  place: ProblemPlace | null;
  variantStep: boolean;
  listInput: string | null;
}

export interface ListedItemResponseDto {
  value: ItemValue;
  label: string;
  budget: Budget | null;
}

export interface FlowInputResponseDto {
  name: string;
  types: InputType[];
  required: boolean;
  default: string | null;
  label: string | null;
  description: string | null;
  options: string[];
  many: boolean;
  min: number | null;
  max: number | null;
  suggests: boolean;
  strict: boolean;
  secret: boolean;
  items: ListedItemResponseDto[] | null;
  budget: Budget | null;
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

export interface LocalFileResponseDto {
  path: string;
  change: LocalFileChange["change"];
  diff: ScriptDiff | null;
}

export interface LocalChangesResponseDto {
  files: LocalFileResponseDto[];
  stepCount: number;
  problem: string | null;
  problemDetail: FlowProblemDetailResponseDto | null;
}

export interface FlowDetailResponseDto extends FlowSummaryResponseDto {
  source: FlowSourceResponseDto | null;
  localChanges: LocalChangesResponseDto | null;
  deletable: boolean;
  isNew: boolean;
  label: string;
  path: string;
  defaults: FlowDefaults;
  inputs: FlowInputResponseDto[];
  steps: FlowStepResponseDto[];
  problemDetail: FlowProblemDetailResponseDto | null;
}
