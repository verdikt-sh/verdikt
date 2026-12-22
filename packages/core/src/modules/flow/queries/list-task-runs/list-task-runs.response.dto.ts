import type {
  OutputType,
  RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { Budget } from "@repo/core/modules/flow/domain/flow/variant.types";
import type { StepTargetResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";

export interface TaskRunItemResponseDto {
  index: number;
  count: number;
  label: string;
}

export interface RunVariantResponseDto {
  label: string;
  rank: number;
  status: RunStatus | null;
  kept: "kept" | "not-kept" | null;
  skill: string | null;
  model: string | null;
  dir: string | null;
  documents: string | null;
  seq: number | null;
  budget: Budget | null;
  budgetReached: boolean;
  failure: string | null;
}

export interface TaskRunStepResponseDto {
  seq: number;
  stepId: string;
  round: number;
  looped: boolean;
  status: RunStatus;
  target: StepTargetResponseDto;
  item: TaskRunItemResponseDto | null;
  kept: boolean;
  variants: RunVariantResponseDto[] | null;
  keepFailure: string | null;
}

export interface StepOutputResponseDto {
  key: string;
  value: string;
  type: OutputType;
  refresh: string | null;
  show: boolean;
}

export interface TaskOutputResponseDto extends StepOutputResponseDto {
  seq: number;
  stepId: string;
  stepIndex: number;
}

export interface TaskRunResponseDto {
  taskId: string;
  runId: string;
  flowName: string;
  number: number;
  keptFrom: number | null;
  numbered: boolean;
  status: RunStatus;
  stepIndex: number;
  stepCount: number;
  steps: TaskRunStepResponseDto[];
  outputs: TaskOutputResponseDto[];
}

export interface ListTaskRunsResponseDto {
  runs: TaskRunResponseDto[];
}
