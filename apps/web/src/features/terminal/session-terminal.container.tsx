import type {
  FlowRun,
  Session,
  SessionState,
  SessionStatus,
  TerminalSize,
} from "@repo/sdk";
import type { TerminalHandle } from "@repo/sdk/terminal-channel";
import { CircleCheck } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { useAgentLaunchBlock, useNewLineKeys } from "~/api/agent.queries";
import { useFlowRun } from "~/api/flow.queries";
import { useSessionCreating, useSessionTurning } from "~/api/session.mutations";
import { useTaskList, useTaskListRereadWhile } from "~/api/task.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { SessionFailedBar } from "~/components/session-failed-bar";
import { Banner } from "~/components/ui/banner";
import { WakingBar } from "~/components/waking-bar";
import { KeptScreen } from "~/features/terminal/components/kept-screen";
import { LoadedTerminalView } from "~/features/terminal/components/loaded-terminal-view";
import { endingText } from "~/features/terminal/components/shell-ended";
import { WakingCover } from "~/features/terminal/components/waking-cover";
import { useStepTrust } from "~/features/terminal/hooks/use-step-trust";
import { KeptScreenContainer } from "~/features/terminal/kept-screen.container";
import { forgetLast, keptGrid } from "~/features/terminal/lib/xterm-keep";
import {
  type TerminalEnding,
  useShownTerminalId,
  useTerminalActions,
  useTerminalEnding,
  useTerminalOlderThan,
  useTerminalRestoring,
} from "~/features/terminal/stores/terminal";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { type OpenPath, useOpenPath } from "~/hooks/use-open-path";
import { useSessionFailure } from "~/hooks/use-session-failure";
import {
  endWaking,
  endWakingAtLatest,
  readSessionWaking,
  useSessionWokenAt,
} from "~/hooks/use-session-waking";
import { openHostTerminal } from "~/lib/host";
import { retryOffered } from "~/lib/run-control";
import { everyTask } from "~/lib/task-cache";

const LABEL = "Session";

const FIRST_GRID: TerminalSize = { cols: 80, rows: 24 };

type NotOpenedProps = {
  ending: TerminalEnding;
  sessionId: string;
  taskId: string | null;
  disabledReason: string | null;
  onRetry: () => void;
};

function agentTerminalOf(sessionId: string): () => Promise<TerminalHandle> {
  return async () => {
    try {
      return await openHostTerminal({
        program: "agent",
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

function useRetryOnceRunning(
  sessionId: string,
  {
    session,
    ending,
  }: { session: Session | undefined; ending: TerminalEnding | undefined },
): void {
  const actions = useTerminalActions();
  const refusedAt = useRef<SessionStatus | undefined>(undefined);
  const status = session?.state === "on" ? session.status : undefined;
  const refused =
    ending?.kind === "refused" && ending.code === "SESSION.ALREADY_RUNNING";

  useEffect(() => {
    if (!refused || status === undefined) {
      return;
    }
    const before = refusedAt.current;
    refusedAt.current = status;
    if (before !== undefined && before !== status) {
      void actions.open(sessionId, agentTerminalOf(sessionId));
    }
  }, [actions, sessionId, status, refused]);
}

function useOpenedOnceForgotten(
  sessionId: string,
  { on, ended }: { on: boolean; ended: boolean },
): void {
  const actions = useTerminalActions();
  const hadEnded = useRef(false);

  useEffect(() => {
    if (ended) {
      hadEnded.current = true;
    } else if (hadEnded.current) {
      hadEnded.current = false;
      if (on) {
        void actions.openIfNone(sessionId, agentTerminalOf(sessionId));
      }
    }
  }, [actions, sessionId, on, ended]);
}

function useWakingUntilDrawn(
  sessionId: string,
  {
    waking,
    shownId,
    formerEnding,
  }: { waking: boolean; shownId: string | undefined; formerEnding: boolean },
): void {
  const shownOf = useRef<string | null>(null);

  useEffect(() => {
    if (formerEnding) {
      shownOf.current = null;
    } else if (shownId !== undefined) {
      shownOf.current = sessionId;
      endWakingAtLatest(sessionId);
    } else if (shownOf.current === sessionId) {
      shownOf.current = null;
      endWaking(sessionId);
    }
  }, [sessionId, shownId, formerEnding]);

  useEffect(() => {
    if (!waking) {
      forgetLast(sessionId);
    }
  }, [sessionId, waking]);
}

function useTerminalOfThisWake(sessionId: string): {
  shownId: string | undefined;
  waking: boolean;
  formerEnding: boolean;
} {
  const openId = useShownTerminalId(sessionId);
  const wokenAt = useSessionWokenAt(sessionId);
  const formerEnding = useTerminalOlderThan(sessionId, wokenAt);
  return {
    shownId: formerEnding ? undefined : openId,
    waking: wokenAt !== null,
    formerEnding,
  };
}

function useSessionShown(
  taskId: string,
  sessionId: string,
): {
  session: Session | undefined;
  agent: string | null;
  reportedTaskId: string | null;
} {
  const { data: list } = useTaskList();
  const session = (list === undefined ? [] : everyTask(list))
    .find((task) => task.id === taskId)
    ?.sessions.find((one) => one.id === sessionId);
  const listed = list?.tasks.some(({ id }) => id === taskId) ?? false;
  return {
    session,
    agent: session?.agent ?? null,
    reportedTaskId: listed ? taskId : null,
  };
}

export function SessionTerminalContainer({
  taskId,
  sessionId,
}: {
  taskId: string;
  sessionId: string;
}) {
  const { session, agent, reportedTaskId } = useSessionShown(taskId, sessionId);
  const state: SessionState | undefined = session?.state;
  const paths = useOpenPath(taskId);
  const { shownId, waking, formerEnding } = useTerminalOfThisWake(sessionId);
  const restoring = useTerminalRestoring(sessionId);
  const ending = useTerminalEnding(sessionId);
  const actions = useTerminalActions();
  const hostStatus = useHostConnectionStatus();
  const turning = useSessionTurning(sessionId);
  const creating = useSessionCreating(sessionId);
  useWakingUntilDrawn(sessionId, { waking, shownId, formerEnding });
  const agentLaunchBlock = useAgentLaunchBlock(agent);
  const seenOff = useRef(false);

  useEffect(() => {
    if (state === "off") {
      seenOff.current = true;
      return;
    }
    if (state !== "on" || restoring || turning || creating || formerEnding) {
      return;
    }
    if (readSessionWaking(sessionId)) {
      actions.forgetEnding(sessionId);
    }
    if (seenOff.current) {
      seenOff.current = false;
      void actions.open(sessionId, agentTerminalOf(sessionId));
    } else {
      void actions.openIfNone(sessionId, agentTerminalOf(sessionId));
    }
  }, [actions, sessionId, state, restoring, turning, creating, formerEnding]);

  const endedWhileOff = state === "off" && ending !== undefined;
  useEffect(() => {
    if (endedWhileOff) {
      actions.forgetEnding(sessionId);
    }
  }, [actions, sessionId, endedWhileOff]);

  useOpenedOnceForgotten(sessionId, {
    on: state === "on",
    ended: ending !== undefined,
  });
  useRetryOnceRunning(sessionId, { session, ending });

  const conversationGone =
    ending?.kind === "refused" &&
    ending.code === "SESSION.CONVERSATION_NOT_FOUND";

  useTaskListRereadWhile(
    (ending?.kind === "exited" || conversationGone) && state === "on",
  );

  if (shownId !== undefined) {
    return (
      <ShownSession
        sessionId={sessionId}
        agent={agent}
        terminalId={shownId}
        paths={paths}
        waking={waking}
      />
    );
  }
  if (state === "off") {
    return <KeptScreenContainer sessionId={sessionId} />;
  }
  if (state !== "on" || hostStatus === "lost" || hostStatus === "restarting") {
    return null;
  }
  if (conversationGone) {
    return <LoadingIndicator />;
  }
  if (ending?.kind === "refused" || ending?.kind === "lost") {
    return (
      <NotOpened
        ending={ending}
        sessionId={sessionId}
        taskId={reportedTaskId}
        disabledReason={agentLaunchBlock}
        onRetry={() => {
          void actions.open(sessionId, agentTerminalOf(sessionId));
        }}
      />
    );
  }
  return <Opening sessionId={sessionId} woken={waking} />;
}

function ShownSession({
  sessionId,
  agent,
  terminalId,
  paths,
  waking,
}: {
  sessionId: string;
  agent: string | null;
  terminalId: string;
  paths: OpenPath;
  waking: boolean;
}) {
  const newLineKeys = useNewLineKeys(agent);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <LoadedTerminalView
        terminalId={terminalId}
        label={LABEL}
        keep={sessionId}
        surface="page"
        paths={paths}
        shiftEnter={newLineKeys}
        onDrawn={() => {
          endWaking(sessionId);
        }}
      />
      {waking && <WakingCover place={sessionId} terminalId={terminalId} />}
    </div>
  );
}

function NotOpened({
  ending,
  sessionId,
  taskId,
  disabledReason,
  onRetry,
}: NotOpenedProps) {
  const run = useFlowRun(sessionId);
  if (ending.kind === "refused" && ending.code === "SESSION.CANNOT_RESUME") {
    return <RanOnceScreen sessionId={sessionId} cause={endingText(ending)} />;
  }
  if (ending.kind === "refused" && ending.code === "FLOW_START.NOT_TRUSTED") {
    return (
      <NotTrusted
        cause={endingText(ending)}
        sessionId={sessionId}
        taskId={taskId}
        disabledReason={disabledReason}
        onTrusted={onRetry}
      />
    );
  }
  const bar = (
    <SessionFailedBar
      cause={endingText(ending)}
      taskId={taskId}
      retry="Resume session"
      disabledReason={disabledReason}
      retrying={false}
      onRetry={onRetry}
    />
  );
  return (
    <>
      <KeptScreen place={sessionId} />
      {run !== null && retryOffered(run) ? (
        <UnlessToldAbove run={run}>{bar}</UnlessToldAbove>
      ) : (
        bar
      )}
    </>
  );
}

function UnlessToldAbove({
  run,
  children,
}: {
  run: FlowRun;
  children: ReactNode;
}) {
  return useSessionFailure(run) === null ? children : null;
}

function NotTrusted({
  cause,
  sessionId,
  taskId,
  disabledReason,
  onTrusted,
}: {
  cause: string;
  sessionId: string;
  taskId: string | null;
  disabledReason: string | null;
  onTrusted: () => void;
}) {
  const trust = useStepTrust(sessionId, onTrusted);
  return (
    <>
      <KeptScreen place={sessionId} />
      <SessionFailedBar
        cause={cause}
        taskId={taskId}
        action="Review and start"
        retry="Read what the server runs, then start the step"
        disabledReason={disabledReason}
        retrying={trust.reviewing}
        onRetry={trust.review}
      />
      {trust.dialog}
    </>
  );
}

function RanOnceScreen({
  sessionId,
  cause,
}: {
  sessionId: string;
  cause: string;
}) {
  return (
    <>
      <KeptScreenContainer sessionId={sessionId} />
      <Banner
        tone="muted"
        role="status"
        edge="bottom"
        fit="wrap"
        icon={<CircleCheck aria-hidden="true" className="size-3.5" />}
        title={cause}
      />
    </>
  );
}

function Opening({ sessionId, woken }: { sessionId: string; woken: boolean }) {
  return woken ? (
    <>
      <KeptScreenContainer sessionId={sessionId} />
      <WakingBar />
    </>
  ) : (
    <LoadingIndicator />
  );
}
