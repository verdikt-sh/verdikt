import { usePauseRun } from "~/api/flow.mutations";
import { notifyFailure } from "~/lib/notify";

export function usePauseFlow(): (runId: string) => void {
  const pause = usePauseRun();
  return (runId) => {
    void pause.mutateAsync({ runId }).then(
      ({ handled }) => {
        if (!handled) {
          notifyFailure(null, "FLOW.RUN_NOT_PAUSED");
        }
      },
      (error: unknown) => {
        notifyFailure(error, "FLOW.RUN_NOT_PAUSED");
      },
    );
  };
}
