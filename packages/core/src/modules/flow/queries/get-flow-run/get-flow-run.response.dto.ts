import type {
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
    }
  | {
      kind: "script";
      id: string;
      path: string;
      transition: "goes-on";
      outputs: Record<string, string>;
    };

export type StepTargetResponseDto =
  | { kind: "session"; sessionId: string }
  | { kind: "step"; runId: string; seq: number };

export interface FlowRunResponseDto {
  runId: string;
  status: RunStatus;
  flowName: string;
  steps: FlowRunStepResponseDto[];
  stepIndex: number;
  missing: string[];
  done: boolean;
  next: StepTargetResponseDto | null;
}
