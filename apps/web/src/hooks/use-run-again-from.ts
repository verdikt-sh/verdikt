import type { RunAgainInput } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";

import { useRunFlowAgain } from "~/api/flow.mutations";
import { notifyFailure } from "~/lib/notify";
import { stepLink } from "~/lib/step-link";

export type RunAgainFrom = {
  starting: boolean;
  start: (input: RunAgainInput, onStarted: () => void) => void;
};

export function useRunAgainFrom(taskId: string): RunAgainFrom {
  const runAgain = useRunFlowAgain();
  const navigate = useNavigate();
  return {
    starting: runAgain.isPending,
    start: (input, onStarted) => {
      runAgain.mutate(input, {
        onSuccess: ({ target }) => {
          onStarted();
          if (target !== null) {
            void navigate(stepLink(taskId, target));
          }
        },
        onError: (error) => {
          notifyFailure(error, "FLOW.RUN_NOT_STARTED_AGAIN");
        },
      });
    },
  };
}
