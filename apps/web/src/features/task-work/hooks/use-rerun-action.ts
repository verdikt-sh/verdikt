import type { FlowRun } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";

import { useRerunStep } from "~/api/flow.mutations";
import { notifyFailure } from "~/lib/notify";
import { stepLink } from "~/lib/step-link";

export function useRerunAction(
  taskId: string,
  run: Pick<FlowRun, "runId" | "seq">,
) {
  const rerun = useRerunStep();
  const navigate = useNavigate();
  return {
    label: "Rerun the step",
    busy: rerun.isPending,
    onClick: () => {
      void rerun.mutateAsync({ runId: run.runId, seq: run.seq }).then(
        ({ target }) => {
          if (target !== null) {
            void navigate(stepLink(taskId, target));
          }
        },
        (error: unknown) => {
          notifyFailure(error, "FLOW.STEP_NOT_RERUN");
        },
      );
    },
  };
}
