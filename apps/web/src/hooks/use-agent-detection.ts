import { useQueryClient } from "@tanstack/react-query";

import { useWindowFocus } from "~/hooks/use-window-focus";
import { lookForMissingAgents, readSignInsAgain } from "~/lib/agent-queries";

export function useAgentDetection(): void {
  const queryClient = useQueryClient();
  useWindowFocus(() => {
    void lookForMissingAgents(queryClient);
    void readSignInsAgain(queryClient);
  });
}
