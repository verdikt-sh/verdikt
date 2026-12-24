import type {
  DefinedRoute,
  FrozenScript,
  SnapshotOutput,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import type { VariantStep } from "@repo/core/modules/flow/domain/flow/variant.types";
import type { AgentName } from "@repo/core/modules/session/domain/session/agent.catalog";
import type {
  SessionEffort,
  WorkflowEnd,
} from "@repo/core/modules/session/domain/session/session.types";

export const WORKFLOW_OUTPUT = "result";

export interface FlowWorkflowStep {
  kind: "workflow";
  id: string | null;
  workflow: string;
  args: string | null;
  agent: AgentName | null;
  model: string | null;
  effort: SessionEffort | null;
  foreach: string | null;
  place: ProblemPlace | null;
  route: DefinedRoute | null;
}

export interface SnapshotWorkflowStep {
  kind: "workflow";
  id: string;
  workflow: string;
  script: FrozenScript;
  args: string | null;
  agent: AgentName | null;
  model: string;
  effort: SessionEffort;
  transition: "goes-on";
  foreach: string | null;
  variantStep: VariantStep | null;
  outputs: SnapshotOutput[];
  route: StepRoute | null;
  notify: null;
}

export interface WorkflowStepCheck {
  step: FlowWorkflowStep;
  index: number;
}

export interface WorkflowEndSeen {
  workflow: string;
  end: WorkflowEnd;
  finished: boolean;
}

export type WorkflowOutcome =
  | { kind: "result"; value: string }
  | { kind: "failed"; reason: string }
  | { kind: "late"; reason: string }
  | { kind: "running" };

export interface WorkflowResume {
  sessionId: string;
  runId: string;
}

export interface WorkflowStartAt {
  seq: number;
  copy: string;
  resume: WorkflowResume | null;
}
