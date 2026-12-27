import { useEffect, useRef } from "react";

import { useAgentAccounts } from "~/api/agent-account.queries";
import { useTerminalActions } from "~/features/terminal/stores/terminal";

export function useAccountRestarts(): void {
  const { overview } = useAgentAccounts();
  const actions = useTerminalActions();
  const lastAccounts = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    for (const { sessionId, accountId } of overview?.sessions ?? []) {
      if (accountId === null) {
        continue;
      }
      const before = lastAccounts.current.get(sessionId);
      lastAccounts.current.set(sessionId, accountId);
      if (before !== undefined && before !== accountId) {
        actions.forgetEnding(sessionId);
      }
    }
  }, [actions, overview]);
}
