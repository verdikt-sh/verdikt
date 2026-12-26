import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { flowsFromOf } from "~/lib/flows-from";
import { type StartAsk, startAskOf } from "~/lib/start-ask";

export function useFlowStartAsk(flowId: string): StartAsk | null {
  const { home, repos } = useTaskRepo(flowId);
  return repos.isPending && flowsFromOf(flowId) === "repository"
    ? null
    : startAskOf(home);
}
