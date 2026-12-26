import { useResumeRun } from "~/api/flow.mutations";
import { useGoOnTo } from "~/hooks/use-go-on-to";
import { notifyFailure } from "~/lib/notify";

export type ResumeFlow = {
  resume: (runId: string) => void;
};

export function useResumeFlow(taskId: string): ResumeFlow {
  const resumeRun = useResumeRun();
  const goOnTo = useGoOnTo(taskId);
  return {
    resume: (runId) => {
      resumeRun.mutate(
        { runId },
        {
          onSuccess: ({ target }) => {
            goOnTo(target);
          },
          onError: (error) => {
            notifyFailure(error, "FLOW.RUN_NOT_RESUMED");
          },
        },
      );
    },
  };
}
