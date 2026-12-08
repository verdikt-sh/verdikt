import type { Transition } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface FlowRunResponseDto {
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
