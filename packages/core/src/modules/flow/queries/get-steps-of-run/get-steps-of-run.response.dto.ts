import type { StepStatus } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type {
  RunStatus,
  SnapshotStep,
  StepSession,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowSourceResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type {
  StepOutputResponseDto,
  SubStepResponseDto,
} from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";
import type { AgentName } from "@repo/core/modules/session/session.service";

export interface StepRunResponseDto extends SubStepResponseDto {
  outputs: StepOutputResponseDto[];
  answer: string | null;
  startedAt: string;
  endedAt: string | null;
  attempts: StepAttemptResponseDto[];
}

export interface StepAttemptResponseDto {
  attempt: number;
  sessionId: string | null;
  status: RunStatus | null;
  failure: string | null;
  exitCode: number | null;
  signal: string | null;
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
  kind: SnapshotStep["kind"];
  does: string;
  next: StepEdgeResponseDto[];
  status: StepStatus;
  session: StepSession | null;
  max: number | null;
  stepRuns: StepRunResponseDto[];
  agent: AgentName | null;
}

export interface StepsOfRunResponseDto {
  startedAt: string;
  source: FlowSourceResponseDto | null;
  inputs: { name: string; value: string }[];
  steps: StepWithRunsResponseDto[];
}
