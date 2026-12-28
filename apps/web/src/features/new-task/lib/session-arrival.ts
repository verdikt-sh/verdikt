import type { PrepareFlowInput, StepTarget } from "@repo/sdk";

import type { Space } from "~/lib/in-space";
import type { MessageCode } from "~/lib/messages";
import type { StartAnswers } from "~/lib/start-check";

export type SessionArrival = {
  space: Space;
  agents: readonly string[];
  at: { taskId: string; sessionId: string };
  flowWaitsOn: "this-page" | "task-page";
  asks: PrepareFlowInput | null;
  send: (answers: StartAnswers) => Promise<{ flowStep: StepTarget | null }>;
  refused: {
    code: MessageCode;
    restore: () => void;
    back: () => Promise<void>;
  };
};
