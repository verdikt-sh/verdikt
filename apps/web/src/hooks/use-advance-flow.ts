import type { FlowRun } from "@repo/sdk";
import { useRef } from "react";

import { useNextStep } from "~/api/flow.mutations";
import { nextStepOffered } from "~/lib/flow-entries";
import { notifyFailure } from "~/lib/notify";

export type AdvanceFlow = {
  advancing: boolean;
  advance: (sessionId: string, flow: FlowRun) => void;
};

export function useAdvanceFlow(): AdvanceFlow {
  const nextStep = useNextStep();
  const sent = useRef(false);
  return {
    advancing: nextStep.isPending,
    advance: (sessionId, flow) => {
      if (sent.current || !nextStepOffered(flow)) {
        return;
      }
      sent.current = true;
      nextStep.mutate(
        { sessionId, fromStep: flow.seq },
        {
          onError: () => {
            notifyFailure(null, "FLOW.STEP_NOT_STARTED");
          },
          onSettled: () => {
            sent.current = false;
          },
        },
      );
    },
  };
}
