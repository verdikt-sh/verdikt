import { useNavigate } from "@tanstack/react-router";

import { useResumeRun } from "~/api/flow.mutations";
import { notifyFailure } from "~/lib/notify";
import { stepLink } from "~/lib/step-link";

export type ResumeFlow = {
  resuming: boolean;
  resume: (runId: string) => void;
};

export function useResumeFlow(taskId: string): ResumeFlow {
  const resumeRun = useResumeRun();
  const navigate = useNavigate();
  return {
    resuming: resumeRun.isPending,
    resume: (runId) => {
      resumeRun.mutate(
        { runId },
        {
          onSuccess: ({ target }) => {
            if (target !== null) {
              void navigate(stepLink(taskId, target));
            }
          },
          onError: (error) => {
            notifyFailure(error, "FLOW.RUN_NOT_RESUMED");
          },
        },
      );
    },
  };
}
