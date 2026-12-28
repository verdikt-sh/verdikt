import type {
  FlowDefaults,
  Step,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LocalFileChange } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import type { StepEdge } from "@repo/core/modules/flow/domain/step-order/step-order.vo";
import type {
  FlowSummaryResponseDto,
  NotReadyInResponseDto,
} from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import type {
  AgentName,
  SessionEffort,
} from "@repo/core/modules/session/session.service";
import type { ScriptDiff } from "@repo/core/modules/trust/trust.service";

export interface FlowStepResponseDto {
  id: string;
  kind: Step["kind"];
  next: StepEdge[];
  skill: string;
  args: string | null;
  takesLaunchText: boolean;
  description: string | null;
  transition: Transition;
  agent: AgentName | null;
  model: string | null;
  effort: SessionEffort | null;
  problem: string | null;
  place: ProblemPlace | null;
  with: Record<string, string> | null;
  arguments: string[] | null;
  tools: string[];
  confirm: boolean;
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

export interface FlowInWorktreeResponseDto {
  kind: "worktree";
}

export type FlowSourceResponseDto =
  | FlowAtBaseResponseDto
  | FlowInWorkingTreeResponseDto
  | FlowInWorktreeResponseDto;

export interface LocalFileResponseDto {
  path: string;
  change: LocalFileChange["change"];
  discarded: boolean;
  digest: string | null;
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
  notReadyIn: NotReadyInResponseDto[];
  label: string;
  path: string;
  defaults: FlowDefaults & { trustTools: boolean };
  steps: FlowStepResponseDto[];
  agents: (AgentName | null)[];
  modelsAsked: string[];
  problemDetail: FlowProblemDetailResponseDto | null;
}
