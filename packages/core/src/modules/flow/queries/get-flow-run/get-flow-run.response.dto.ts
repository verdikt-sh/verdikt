import type {
  RouteStop,
  StepStatus,
} from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type {
  AskField,
  RunStatus,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export type FlowRunStepResponseDto =
  | {
      kind: "skill";
      skill: string;
      args: string | null;
      prompt: string;
      transition: Transition;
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
      kind: "ask";
      id: string;
      question: string;
      transition: "goes-on";
      status: StepStatus;
      round: number;
    };

export type SuspensionResponseDto =
  | {
      kind: "ask";
      question: string;
      fields: AskField[];
      buttons: string[];
      continues: boolean;
    }
  | { kind: "approval"; payload: string };

export type StepTargetResponseDto =
  | { kind: "session"; sessionId: string }
  | { kind: "step"; runId: string; seq: number };

export interface FlowRunResponseDto {
  runId: string;
  status: RunStatus;
  flowName: string;
  steps: FlowRunStepResponseDto[];
  seq: number;
  stepIndex: number;
  round: number;
  missing: string[];
  stop: RouteStop | null;
  paused: boolean;
  suspension: SuspensionResponseDto | null;
  done: boolean;
  upcoming: number | null;
  next: StepTargetResponseDto | null;
}
