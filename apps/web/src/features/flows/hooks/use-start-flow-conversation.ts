import { useChangeFlow } from "~/api/task.mutations";
import { useOpenFlowConversation } from "~/features/flows/hooks/use-open-flow-conversation";

type FlowConversationStart = Pick<
  ReturnType<typeof useOpenFlowConversation>,
  "ready" | "writing"
> & {
  start: (request: string) => void;
};

export function useStartFlowConversation(
  flowId: string,
): FlowConversationStart {
  const { ready, writing, open } = useOpenFlowConversation();
  const change = useChangeFlow();
  const start = (request: string): void => {
    void open((ids) => change.mutateAsync({ ...ids, flowId, request }));
  };
  return { ready, writing, start };
}
