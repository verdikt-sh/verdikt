import type { RouteStop } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type {
  OutputType,
  RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  LaneMerge,
  MergeFailure,
  MergePhase,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import type {
  Budget,
  StepWorkspace,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import type { StepTargetResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";
import type { AgentName } from "@repo/core/modules/session/session.service";

export interface TaskRunItemResponseDto {
  index: number;
  count: number;
  label: string;
}

export interface RunLaneResponseDto {
  worktree: string | null;
  port: number | null;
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
  worktree: string | null;
}

export interface SubStepResponseDto {
  seq: number;
  stepId: string;
  round: number;
  looped: boolean;
  status: RunStatus;
  target: StepTargetResponseDto;
  earlierSessionIds: string[];
  item: TaskRunItemResponseDto | null;
  kept: boolean;
  variants: RunVariantResponseDto[] | null;
  keepFailure: string | null;
  lane: RunLaneResponseDto | null;
  workspace: StepWorkspace;
  merge: RunMergeResponseDto | null;
  join: "winner" | "all" | null;
  resolving: StepAgentResponseDto | null;
  agent: AgentName | null;
  workflow: string | null;
}

export interface StepAgentResponseDto {
  does: string;
  model: string;
  effort: string;
}

export interface RunMergeResponseDto {
  phase: MergePhase;
  lanes: LaneMerge[];
  next: { id: string; does: string } | null;
  failure: MergeFailure | null;
  resolve: {
    agent: AgentName | null;
    model: string;
    effort: string;
    always: boolean;
  };
  agent: MergeAgentResponseDto | null;
}

export interface MergeAgentResponseDto {
  seq: number;
  sessionId: string | null;
  review: boolean;
  paths: string[];
  hunks: number;
  runsOnce: boolean;
}

export interface SubFlowRunResponseDto {
  runId: string;
  flowName: string;
  status: RunStatus;
  stop: RouteStop | null;
  paused: boolean;
  stepIndex: number;
  stepCount: number;
  steps: SubStepResponseDto[];
}

export interface TaskRunStepResponseDto extends SubStepResponseDto {
  sub: SubFlowRunResponseDto | null;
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
  stop: RouteStop | null;
  paused: boolean;
  stepIndex: number;
  stepCount: number;
  steps: TaskRunStepResponseDto[];
  outputs: TaskOutputResponseDto[];
  agent: AgentName;
}

export interface ListTaskRunsResponseDto {
  runs: TaskRunResponseDto[];
}
