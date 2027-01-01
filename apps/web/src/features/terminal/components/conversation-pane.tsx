import type { Session, Task } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useEffect } from "react";

import { useAgentLabel, useAgentLaunchBlock } from "~/api/agent.queries";
import { useTurnSession } from "~/api/session.mutations";
import { useTaskList } from "~/api/task.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { SessionFailedBar } from "~/components/session-failed-bar";
import { SessionOffBar } from "~/components/session-off-bar";
import { Stage } from "~/components/ui/stage";
import { SessionTerminalContainer } from "~/features/terminal/session-terminal.container";
import { useComingBackFrom } from "~/hooks/use-coming-back-from";
import { useSessionsFailed } from "~/hooks/use-session-statuses";
import { useWakeAsked, type WakeAnswer } from "~/hooks/use-wake-asked";
import { MESSAGES, messageOf } from "~/lib/messages";
import { awaitTerminalOf } from "~/lib/terminal-focus";

const RESUME = "Resume the conversation";

function Line({ children }: { children: string }) {
  return (
    <Stage>
      <p className="px-8 text-center text-body-muted">{children}</p>
    </Stage>
  );
}

function answerOf(facts: {
  off: boolean;
  blocked: boolean;
  resuming: boolean;
}): WakeAnswer {
  if (!facts.off || facts.resuming) {
    return "forget";
  }
  return facts.blocked ? "wait" : "wake";
}

function Conversation({ task, session }: { task: Task; session: Session }) {
  const turn = useTurnSession();
  const blocked = useAgentLaunchBlock(session.agent);
  const failed = useSessionsFailed([session]);
  const agent = useAgentLabel(session.agent);
  const off = session.state === "off";
  const comingBackFrom = useComingBackFrom({
    task,
    session,
    resuming: turn.isPending,
  });
  const resume = (): void => {
    turn.mutate({ taskId: task.id, sessionId: session.id, state: "on" });
  };
  useEffect(() => awaitTerminalOf(session.id), [session.id]);
  useWakeAsked(session.id, {
    answer: answerOf({
      off,
      blocked: blocked !== null,
      resuming: turn.isPending,
    }),
    wake: resume,
  });
  const cause =
    off && turn.isError
      ? MESSAGES[exceptionCodeOf(turn.error) ?? "SESSION.NOT_RESUMED"].text
      : failed
        ? messageOf("SESSION.FAILED", { agent }).text
        : null;
  return (
    <section aria-label="Conversation" className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col">
        <SessionTerminalContainer taskId={task.id} sessionId={session.id} />
      </div>
      {off && cause === null && (
        <SessionOffBar
          code="SESSION.OFF"
          resume={RESUME}
          disabledReason={blocked}
          resuming={turn.isPending}
          comingBackFrom={comingBackFrom}
          onResume={resume}
        />
      )}
      {off && cause !== null && (
        <SessionFailedBar
          cause={cause}
          taskId={null}
          retry={RESUME}
          disabledReason={blocked}
          retrying={turn.isPending}
          onRetry={resume}
        />
      )}
    </section>
  );
}

export function ConversationPane({
  conversation,
}: {
  conversation: { task: Task; sessionId: string } | null;
}) {
  const list = useTaskList();
  if (list.data === undefined) {
    return list.isError ? (
      <Line>{MESSAGES["TASKS.NOT_LOADED"].text}</Line>
    ) : (
      <LoadingIndicator />
    );
  }
  const session = conversation?.task.sessions.find(
    ({ id }) => id === conversation.sessionId,
  );
  if (
    conversation === null ||
    session === undefined ||
    (session.state === "off" && session.conversationMissing)
  ) {
    return <Line>{MESSAGES["FLOW_CONVERSATION.LOST"].text}</Line>;
  }
  return (
    <Conversation key={session.id} task={conversation.task} session={session} />
  );
}
