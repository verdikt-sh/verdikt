import { useEffect } from "react";

import { useAccountRestarts } from "~/features/terminal/hooks/use-account-restarts";
import { useTerminalActions } from "~/features/terminal/stores/terminal";
import { attachHostTerminal } from "~/lib/host";

export function TerminalAttachContainer() {
  const actions = useTerminalActions();
  useAccountRestarts();

  useEffect(() => {
    void actions.restore(attachHostTerminal);
  }, [actions]);

  return null;
}
