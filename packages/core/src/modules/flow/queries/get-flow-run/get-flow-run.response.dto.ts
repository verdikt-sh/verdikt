import type {
  RunStatus,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export interface FlowRunResponseDto {
  runId: string;
  status: RunStatus;
  flowName: string;
  steps: {
    skill: string;
    args: string | null;
    prompt: string;
    transition: Transition;
  }[];
  stepIndex: number;
  done: boolean;
  nextSessionId: string | null;
}
