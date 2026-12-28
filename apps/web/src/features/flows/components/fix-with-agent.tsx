import { Sparkles } from "lucide-react";

import { Button } from "~/components/ui/button";
import { useStartFlowConversation } from "~/features/flows/hooks/use-start-flow-conversation";

const FIX_REQUEST =
  "Fix this flow so that Verdikt accepts it. Keep what it does.";

export function FixWithAgent({ flowId }: { flowId: string }) {
  const { ready, writing, start } = useStartFlowConversation(flowId);
  if (writing.agent === null) {
    return null;
  }
  return (
    <Button
      size="sm"
      disabled={!ready}
      onClick={() => {
        start(FIX_REQUEST);
      }}
    >
      <Sparkles aria-hidden="true" data-icon="inline-start" />
      Fix with {writing.agent.shortLabel}
    </Button>
  );
}
