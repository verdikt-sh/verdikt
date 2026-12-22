import type { RestartRunInput } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";

import { useRestartRun } from "~/api/flow.mutations";
import { notifyFailure } from "~/lib/notify";
import { stepLink } from "~/lib/step-link";

export type RestartFrom = {
  restarting: boolean;
  restart: (input: RestartRunInput, onRestarted: () => void) => void;
};

export function useRestartFrom(taskId: string): RestartFrom {
  const restartRun = useRestartRun();
  const navigate = useNavigate();
  return {
    restarting: restartRun.isPending,
    restart: (input, onRestarted) => {
      restartRun.mutate(input, {
        onSuccess: ({ target }) => {
          if (target === null) {
            notifyFailure(null, "FLOW.RUN_NOT_RESTARTED");
            return;
          }
          onRestarted();
          void navigate(stepLink(taskId, target));
        },
        onError: (error) => {
          notifyFailure(error, "FLOW.RUN_NOT_RESTARTED");
        },
      });
    },
  };
}
