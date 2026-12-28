import { Sparkles } from "lucide-react";

import { useTaskAgentName } from "~/api/agent.queries";
import { Button } from "~/components/ui/button";
import { useStartFlowConversation } from "~/features/flows/hooks/use-start-flow-conversation";

const FIX_REQUEST =
  "Fix this flow so that Verdikt accepts it. Keep what it does.";

export function FixWithAgent({ flowId }: { flowId: string }) {
  const agentName = useTaskAgentName();
  const { ready, blocked, start } = useStartFlowConversation(flowId);
  return (
    <Button
      size="sm"
      disabled={!ready}
      title={blocked ?? undefined}
      onClick={() => {
        start(FIX_REQUEST);
      }}
    >
      <Sparkles aria-hidden="true" data-icon="inline-start" />
      Fix with {agentName}
    </Button>
  );
}
