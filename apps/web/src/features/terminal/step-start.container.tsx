import { useEffect } from "react";

import { claudeOf } from "~/features/terminal/lib/claude-terminal";
import { useTerminalActions } from "~/features/terminal/stores/terminal";
import { onStepStartWaiting } from "~/lib/step-starts";

export function StepStartContainer() {
  const actions = useTerminalActions();

  useEffect(
    () =>
      onStepStartWaiting((sessionId) => {
        void actions.openWaiting(sessionId, claudeOf(sessionId));
      }),
    [actions],
  );

  return null;
}
