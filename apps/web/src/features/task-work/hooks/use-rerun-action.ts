import type { FlowRun } from "@repo/sdk";

import { useRerunStep } from "~/api/flow.mutations";
import { useGoOnFromHere } from "~/hooks/use-go-on-to";
import { notifyFailure } from "~/lib/notify";

export function useRerunAction(
  taskId: string,
  run: Pick<FlowRun, "runId" | "seq">,
) {
  const rerun = useRerunStep();
  const goOnFromHere = useGoOnFromHere();
  return {
    label: "Rerun the step",
    busy: rerun.isPending,
    onClick: () => {
      const goOnTo = goOnFromHere(taskId);
      void rerun.mutateAsync({ runId: run.runId, seq: run.seq }).then(
        ({ target }) => {
          goOnTo(target);
        },
        (error: unknown) => {
          notifyFailure(error, "FLOW.STEP_NOT_RERUN");
        },
      );
    },
  };
}
