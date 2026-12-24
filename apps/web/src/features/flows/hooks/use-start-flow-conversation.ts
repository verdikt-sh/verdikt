import { useChangeFlow } from "~/api/task.mutations";
import { useOpenFlowConversation } from "~/features/flows/hooks/use-open-flow-conversation";

type FlowConversationStart = {
  ready: boolean;
  blocked: string | null;
  start: (request: string) => void;
};

export function useStartFlowConversation(
  flowId: string,
): FlowConversationStart {
  const { ready, blocked, open } = useOpenFlowConversation();
  const change = useChangeFlow();
  const start = (request: string): void => {
    void open((ids) => change.mutateAsync({ ...ids, flowId, request }));
  };
  return { ready, blocked, start };
}
