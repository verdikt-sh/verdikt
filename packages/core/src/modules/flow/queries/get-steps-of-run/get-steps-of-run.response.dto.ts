import type { StepStatus } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type { StepSession } from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  StepOutputResponseDto,
  TaskRunStepResponseDto,
} from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";

export interface StepRunResponseDto extends TaskRunStepResponseDto {
  outputs: StepOutputResponseDto[];
  answer: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface StepEdgeResponseDto {
  answer: string | null;
  to: string | null;
  taken: boolean;
}

export interface StepWithRunsResponseDto {
  id: string;
  does: string;
  next: StepEdgeResponseDto[];
  status: StepStatus;
  session: StepSession | null;
  max: number | null;
  stepRuns: StepRunResponseDto[];
}

export interface StepsOfRunResponseDto {
  startedAt: string;
  base: string | null;
  steps: StepWithRunsResponseDto[];
}
