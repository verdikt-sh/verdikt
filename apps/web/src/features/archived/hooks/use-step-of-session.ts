import { useTaskRuns } from "~/api/flow.queries";
import { sessionsOf } from "~/lib/run-sessions";

export function useStepOfSession(
  taskId: string,
  sessionId: string,
): string | null {
  const steps = useTaskRuns([taskId]).flatMap((run) =>
    run.steps.flatMap((step) => [step, ...(step.sub?.steps ?? [])]),
  );
  return (
    steps.find((step) => sessionsOf([step]).has(sessionId))?.stepId ?? null
  );
}
