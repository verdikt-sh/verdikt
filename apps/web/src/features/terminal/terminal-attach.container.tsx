import { useEffect } from "react";

import { useTerminalActions } from "~/features/terminal/stores/terminal";
import { attachHostTerminal } from "~/lib/host";

export function TerminalAttachContainer() {
  const actions = useTerminalActions();

  useEffect(() => {
    void actions.restore(attachHostTerminal);
  }, [actions]);

  return null;
}
