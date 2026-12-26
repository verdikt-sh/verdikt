import type { RestartRunInput } from "@repo/sdk";

import { useRestartRun } from "~/api/flow.mutations";
import { useGoOnFromHere } from "~/hooks/use-go-on-to";
import { notifyFailure } from "~/lib/notify";

export type RestartFrom = {
  restarting: boolean;
  restart: (input: RestartRunInput, onRestarted: () => void) => void;
};

export function useRestartFrom(taskId: string): RestartFrom {
  const restartRun = useRestartRun();
  const goOnFromHere = useGoOnFromHere();
  return {
    restarting: restartRun.isPending,
    restart: (input, onRestarted) => {
      const goOnTo = goOnFromHere(taskId);
      restartRun.mutate(input, {
        onSuccess: ({ target }) => {
          if (target === null) {
            notifyFailure(null, "FLOW.RUN_NOT_RESTARTED");
            return;
          }
          onRestarted();
          goOnTo(target);
        },
        onError: (error) => {
          notifyFailure(error, "FLOW.RUN_NOT_RESTARTED");
        },
      });
    },
  };
}
