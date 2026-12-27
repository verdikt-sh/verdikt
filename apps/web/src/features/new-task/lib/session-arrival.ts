import type { PrepareFlowInput, StepTarget } from "@repo/sdk";

import type { MessageCode } from "~/lib/messages";

export type SessionArrival = {
  at: { taskId: string; sessionId: string };
  flowWaitsOn: "this-page" | "task-page";
  asks: PrepareFlowInput | null;
  send: (withoutTools: string[]) => Promise<{ flowStep: StepTarget | null }>;
  refused: {
    code: MessageCode;
    restore: () => void;
    back: () => Promise<void>;
  };
};
