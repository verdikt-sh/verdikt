import type { TerminalSize } from "@repo/sdk";
import type { TerminalHandle } from "@repo/sdk/terminal-channel";
import { useParams } from "@tanstack/react-router";
import { useEffect } from "react";

import { LoadingIndicator } from "~/components/loading-indicator";
import { LoadedTerminalView } from "~/features/terminal/components/loaded-terminal-view";
import { ShellEnded } from "~/features/terminal/components/shell-ended";
import {
  useShownTerminalId,
  useTerminalActions,
  useTerminalEnding,
  useTerminalOpening,
  useTerminalRestoring,
} from "~/features/terminal/stores/terminal";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { useOpenPath } from "~/hooks/use-open-path";
import { openHostTerminal } from "~/lib/host";

const FIRST_GRID: TerminalSize = { cols: 80, rows: 24 };

const LABEL = "Task shell";

function shellOf(taskId: string): () => Promise<TerminalHandle> {
  return () =>
    openHostTerminal({ program: "shell", taskId, cwd: null, ...FIRST_GRID });
}

export function TaskShellContainer() {
  const taskId = useParams({
    from: "/_app/tasks/$taskId/work",
    select: (params) => params.taskId,
  });
  const shownId = useShownTerminalId(taskId);
  const opening = useTerminalOpening(taskId);
  const restoring = useTerminalRestoring(taskId);
  const ending = useTerminalEnding(taskId);
  const actions = useTerminalActions();
  const hostStatus = useHostConnectionStatus();
  const paths = useOpenPath(taskId);

  useEffect(() => {
    if (!restoring) {
      void actions.openIfNone(taskId, shellOf(taskId));
    }
  }, [actions, taskId, restoring]);

  if (shownId !== undefined) {
    return (
      <LoadedTerminalView terminalId={shownId} label={LABEL} paths={paths} />
    );
  }
  if (hostStatus === "lost" || hostStatus === "restarting") {
    return null;
  }
  if (ending === undefined) {
    return <LoadingIndicator />;
  }
  return (
    <ShellEnded
      label={LABEL}
      ending={ending}
      opening={opening}
      onOpen={() => {
        void actions.open(taskId, shellOf(taskId));
      }}
    />
  );
}
