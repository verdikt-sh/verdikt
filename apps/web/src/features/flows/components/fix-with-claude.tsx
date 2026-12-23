import type { FlowProblemDetail } from "@repo/sdk";
import { Sparkles } from "lucide-react";

import { Button } from "~/components/ui/button";
import { useStartFlowConversation } from "~/features/flows/hooks/use-start-flow-conversation";
import { fixRequestOf } from "~/lib/flow-fix";

type FixWithClaudeProps = { flowId: string; problem: FlowProblemDetail };

export function FixWithClaude({ flowId, problem }: FixWithClaudeProps) {
  const { ready, blocked, start } = useStartFlowConversation(flowId);
  return (
    <Button
      size="sm"
      disabled={!ready}
      title={blocked ?? undefined}
      onClick={() => {
        start(fixRequestOf(problem));
      }}
    >
      <Sparkles aria-hidden="true" data-icon="inline-start" />
      Fix with Claude
    </Button>
  );
}
