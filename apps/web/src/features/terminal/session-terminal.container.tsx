import type { SessionState, TerminalSize } from "@repo/sdk";
import type { TerminalHandle } from "@repo/sdk/terminal-channel";
import { useParams } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { useAgentLaunchBlock } from "~/api/claude-code.queries";
import { useLastSessionScreen } from "~/api/session-screen.queries";
import { useSessionCreating, useSessionTurning } from "~/api/session.mutations";
import { useTaskList, useTaskListRereadWhile } from "~/api/task.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { SessionFailedBar } from "~/components/session-failed-bar";
import { WakingBar } from "~/components/waking-bar";
import { KeptScreen } from "~/features/terminal/components/kept-screen";
import { LoadedTerminalView } from "~/features/terminal/components/loaded-terminal-view";
import { endingText } from "~/features/terminal/components/shell-ended";
import { hasKeptXterm, keptGrid } from "~/features/terminal/lib/xterm-keep";
import {
  useShownTerminalId,
  useTerminalActions,
  useTerminalEnding,
  useTerminalRestoring,
} from "~/features/terminal/stores/terminal";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { useOpenPath } from "~/hooks/use-open-path";
import {
  endWaking,
  readSessionWaking,
  useSessionWaking,
} from "~/hooks/use-session-waking";
import { attachHostTerminal, openHostTerminal } from "~/lib/host";

const FIRST_GRID: TerminalSize = { cols: 80, rows: 24 };

const LABEL = "Session";

const CLAUDE_CODE_NEW_LINE = "\u001B\r";

function claudeOf(sessionId: string): () => Promise<TerminalHandle> {
  return async () => {
    try {
      return await openHostTerminal({
        program: "claude",
        sessionId,
        taskId: null,
        cwd: null,
        ...(keptGrid(sessionId) ?? FIRST_GRID),
      });
    } catch (error) {
      endWaking(sessionId);
      throw error;
    }
  };
}

export function SessionTerminalContainer() {
  const { taskId, sessionId } = useParams({
    from: "/_app/tasks/$taskId/sessions/$sessionId",
  });
  const taskList = useTaskList();
  const state: SessionState | undefined = taskList.data?.tasks
    .find((task) => task.id === taskId)
    ?.sessions.find((session) => session.id === sessionId)?.state;
  const paths = useOpenPath(taskId);
  const shownId = useShownTerminalId(sessionId);
  const restoring = useTerminalRestoring(sessionId);
  const ending = useTerminalEnding(sessionId);
  const actions = useTerminalActions();
  const hostStatus = useHostConnectionStatus();
  const turning = useSessionTurning();
  const creating = useSessionCreating(sessionId);
  const waking = useSessionWaking(sessionId);
  const agentLaunchBlock = useAgentLaunchBlock();
  const seenOff = useRef(false);

  useEffect(() => {
    void actions.restore(attachHostTerminal);
  }, [actions]);

  useEffect(() => {
    if (state === "off") {
      seenOff.current = true;
      return;
    }
    if (state !== "on" || restoring || turning || creating) {
      return;
    }
    if (readSessionWaking(sessionId)) {
      actions.forgetEnding(sessionId);
    }
    if (seenOff.current) {
      seenOff.current = false;
      void actions.open(sessionId, claudeOf(sessionId));
    } else {
      void actions.openIfNone(sessionId, claudeOf(sessionId));
    }
  }, [actions, sessionId, state, restoring, turning, creating]);

  useEffect(() => {
    if (shownId !== undefined) {
      endWaking(sessionId);
    }
  }, [sessionId, shownId]);

  const endedWhileOff = state === "off" && ending !== undefined;
  useEffect(() => {
    if (endedWhileOff) {
      actions.forgetEnding(sessionId);
    }
  }, [actions, sessionId, endedWhileOff]);

  const conversationGone =
    ending?.kind === "refused" &&
    ending.code === "SESSION.CONVERSATION_NOT_FOUND";

  useTaskListRereadWhile(
    (ending?.kind === "exited" || conversationGone) && state === "on",
  );

  if (shownId !== undefined) {
    return (
      <LoadedTerminalView
        terminalId={shownId}
        label={LABEL}
        keep={sessionId}
        surface="page"
        paths={paths}
        shiftEnter={CLAUDE_CODE_NEW_LINE}
      />
    );
  }
  if (state === "off") {
    return <OffScreen sessionId={sessionId} />;
  }
  if (state !== "on" || hostStatus === "lost" || hostStatus === "restarting") {
    return null;
  }
  if (conversationGone) {
    return <LoadingIndicator />;
  }
  if (ending?.kind === "refused" || ending?.kind === "lost") {
    return (
      <>
        <KeptScreen place={sessionId} />
        <SessionFailedBar
          cause={endingText(ending)}
          taskId={taskId}
          retry="Resume session"
          disabledReason={agentLaunchBlock}
          retrying={false}
          onRetry={() => {
            void actions.open(sessionId, claudeOf(sessionId));
          }}
        />
      </>
    );
  }
  return <Opening place={sessionId} woken={waking} />;
}

function OffScreen({ sessionId }: { sessionId: string }) {
  const lastScreen = useLastSessionScreen(sessionId, {
    enabled: !hasKeptXterm(sessionId),
  });
  return <KeptScreen place={sessionId} lastScreen={lastScreen} />;
}

function Opening({ place, woken }: { place: string; woken: boolean }) {
  return woken ? (
    <>
      <KeptScreen place={place} />
      <WakingBar />
    </>
  ) : (
    <LoadingIndicator />
  );
}
