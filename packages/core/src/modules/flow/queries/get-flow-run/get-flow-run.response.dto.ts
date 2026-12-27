import type {
  RouteStop,
  StepStatus,
} from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type { AnswererKind } from "@repo/core/modules/flow/domain/flow/answerer.types";
import type {
  AskField,
  RunStatus,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { UnresolvedConflict } from "@repo/core/modules/flow/domain/flow/merge.types";
import type { FlowSourceResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type { AgentName } from "@repo/core/modules/session/session.service";
import type { SkillVersion } from "@repo/core/modules/skill/skill.service";

export type FlowRunStepResponseDto =
  | {
      kind: "skill";
      id: string;
      skill: string;
      version: SkillVersion | null;
      args: string | null;
      prompt: string;
      transition: Transition;
      status: StepStatus;
      round: number;
    }
  | {
      kind: "workflow";
      workflow: string;
      args: string | null;
      prompt: string;
      transition: "goes-on";
      status: StepStatus;
      round: number;
    }
  | {
      kind: "script";
      id: string;
      path: string;
      transition: "goes-on";
      outputs: Record<string, string>;
      status: StepStatus;
      round: number;
    }
  | {
      kind: "tool";
      id: string;
      tool: string;
      with: Record<string, string> | null;
      arguments: string[] | null;
      confirm: boolean;
      transition: "goes-on";
      outputs: Record<string, string>;
      status: StepStatus;
      round: number;
    }
  | {
      kind: "ask";
      id: string;
      question: string;
      transition: "goes-on";
      status: StepStatus;
      round: number;
    }
  | {
      kind: "choose";
      id: string;
      question: string | null;
      variants: string;
      transition: "goes-on";
      status: StepStatus;
      round: number;
    }
  | {
      kind: "merge";
      id: string;
      transition: "goes-on";
      status: StepStatus;
      round: number;
    }
  | {
      kind: "flow";
      id: string;
      flow: string;
      foreach: boolean;
      transition: "goes-on";
      outputs: Record<string, string>;
      status: StepStatus;
      round: number;
    };

export interface NotifyResponseDto {
  script: string;
  failed: boolean;
}

export type SuspensionResponseDto =
  | {
      kind: "ask";
      question: string;
      fields: AskField[];
      buttons: string[];
      continues: boolean;
      notify: NotifyResponseDto | null;
    }
  | { kind: "approval"; payload: string; notify: NotifyResponseDto | null }
  | {
      kind: "choice";
      question: string | null;
      variants: {
        label: string;
        kind: "skill" | "script" | "tool" | "flow" | "workflow";
        agent: AgentName | null;
        flow: string | null;
        stepCount: number | null;
        durationMs: number | null;
        rank: number | null;
        score: number | null;
        why: string[];
        dir: string | null;
        ruledOut: "failed" | "skipped" | null;
      }[];
      suggested: string | null;
      reasons: string[];
      variantStep: boolean;
      notify: NotifyResponseDto | null;
    };

export interface RecordedAnswerResponseDto {
  kind: AnswererKind;
  by: string | null;
  via: string | null;
  note: string | null;
  script: string | null;
  choice: string | null;
  at: Date;
}

export type StepTargetResponseDto =
  | { kind: "session"; sessionId: string }
  | { kind: "step"; runId: string; seq: number };

export interface FlowRunResponseDto {
  runId: string;
  status: RunStatus;
  flowName: string;
  source: FlowSourceResponseDto | null;
  steps: FlowRunStepResponseDto[];
  seq: number;
  stepIndex: number;
  round: number;
  missing: string[];
  stop: RouteStop | null;
  paused: boolean;
  conflict: UnresolvedConflict | null;
  suspension: SuspensionResponseDto | null;
  answer: RecordedAnswerResponseDto | null;
  done: boolean;
  upcoming: number | null;
  next: StepTargetResponseDto | null;
  parent: RunParentResponseDto | null;
  continues: boolean;
  skipTo: SkipTargetResponseDto[] | null;
  reruns: string[];
}

export interface SkipTargetResponseDto {
  to: string;
  does: string | null;
  stepIndex: number | null;
  answers: string[];
}

export interface RunParentResponseDto {
  runId: string;
  seq: number;
  flowName: string;
  stepId: string;
  stepIndex: number;
  stepCount: number;
}
