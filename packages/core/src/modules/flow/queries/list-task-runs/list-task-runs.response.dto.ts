import type { RunStatus } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { StepTargetResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";

export interface TaskRunItemResponseDto {
  index: number;
  count: number;
  label: string;
}

export interface TaskRunStepResponseDto {
  seq: number;
  stepId: string;
  round: number;
  looped: boolean;
  status: RunStatus;
  target: StepTargetResponseDto;
  item: TaskRunItemResponseDto | null;
}

export interface TaskRunResponseDto {
  taskId: string;
  runId: string;
  flowName: string;
  status: RunStatus;
  stepIndex: number;
  stepCount: number;
  steps: TaskRunStepResponseDto[];
}

export interface ListTaskRunsResponseDto {
  runs: TaskRunResponseDto[];
}
