import type { Session, Task } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useParams, useSearch } from "@tanstack/react-router";
import { useEffect } from "react";

import {
  useAgentLaunchBlock,
  useAnyAgentLaunchBlock,
  useAgentModels,
  useIsUnknownAgent,
  useAgentLabel,
} from "~/api/agent.queries";
import { useFlowRun, useWorkflowPhases } from "~/api/flow.queries";
import { useTaskList } from "~/api/task.queries";
import { useMissingWorktree } from "~/api/worktree-presence.queries";
import { AccountLabel } from "~/components/app-shell/account-label";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { NotFound } from "~/components/app-shell/not-found";
import { TaskInSpace } from "~/components/app-shell/other-space-page";
import { TaskOpenIn } from "~/components/app-shell/task-open-in";
import { LoadingIndicator } from "~/components/loading-indicator";
import { NewConversationLink } from "~/components/new-conversation-link";
import { SessionFailedBar } from "~/components/session-failed-bar";
import { SessionOffBar } from "~/components/session-off-bar";
import { WakingBar } from "~/components/waking-bar";
import { CommandQuestionBar } from "~/features/task-work/components/command-question-bar";
import { ConversationNotFound } from "~/features/task-work/components/conversation-not-found";
import { FlowStrip } from "~/features/task-work/components/flow-strip";
import { PhaseAgents } from "~/features/task-work/components/phase-agents";
import { SessionEndedBar } from "~/features/task-work/components/session-ended-bar";
import { SessionTitle } from "~/features/task-work/components/session-title";
import {
  WorkLine,
  WorkSwitch,
} from "~/features/task-work/components/work-switch";
import { useResumeSession } from "~/features/task-work/hooks/use-resume-session";
import { useSessionAccountBars } from "~/features/task-work/hooks/use-session-account-bars";
import { useSessionsFailed } from "~/hooks/use-session-statuses";
import { useSessionWaking } from "~/hooks/use-session-waking";
import { useWakeAsked, type WakeAnswer } from "~/hooks/use-wake-asked";
import { MESSAGES, messageOf } from "~/lib/messages";
import { pickedUpEndingOf, type PickedUpEnding } from "~/lib/picked-up-task";
import { awaitTerminalOf } from "~/lib/terminal-focus";

type SessionSlots = {
  terminal: React.ReactNode;
  kept: React.ReactNode;
};

type SessionAreaProps = {
  terminal: React.ReactNode;
  bar: React.ReactNode;
};

type WakeFacts = {
  resumable: boolean;
  blocked: boolean;
  resuming: boolean;
};

type OffCode = "SESSION.OFF" | "TASK.OFF";

type OffBarFacts = {
  failure: { text: string } | null;
  taskId: string;
  disabledReason: string | null;
  newDisabledReason: string | null;
  resuming: boolean;
  resume: () => void;
};

type FailureFacts = {
  off: boolean;
  unknownAgent: boolean;
  taskOn: boolean;
  sessionFailed: boolean;
  refusal: { error: unknown } | null;
  agent: string;
};

function useOpenPhase(sessionId: string) {
  const index = useSearch({
    from: "/_app/tasks/$taskId/sessions/$sessionId",
    select: (search) => search.phase ?? null,
  });
  const run = useFlowRun(index === null ? null : sessionId);
  const step = run?.steps[run.stepIndex];
  const phases = useWorkflowPhases(
    run === null || step?.kind !== "workflow"
      ? null
      : { runId: run.runId, seq: run.seq, running: step.status === "running" },
  );
  const phase = phases.find((candidate) => candidate.index === index);
  return phase === undefined
    ? null
    : {
        shown: { title: phase.title, index: phase.index, count: phases.length },
        agents: phase.agents,
      };
}

function SessionArea({ terminal, bar }: SessionAreaProps) {
  return (
    <section aria-label="Session" className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col">{terminal}</div>
      {bar}
    </section>
  );
}

function wakeAnswerOf({ resumable, blocked, resuming }: WakeFacts): WakeAnswer {
  if (!resumable || resuming) {
    return "forget";
  }
  return blocked ? "wait" : "wake";
}

function failureOf({
  off,
  unknownAgent,
  taskOn,
  sessionFailed,
  refusal,
  agent,
}: FailureFacts): { text: string } | null {
  if (off && unknownAgent) {
    return MESSAGES["AGENT.NOT_SET_UP"];
  }
  if (off && refusal !== null) {
    return MESSAGES[exceptionCodeOf(refusal.error) ?? "SESSION.NOT_RESUMED"];
  }
  return taskOn && sessionFailed
    ? messageOf("SESSION.FAILED", { agent })
    : null;
}

function offBarOf(
  code: OffCode,
  {
    failure,
    taskId,
    disabledReason,
    newDisabledReason,
    resuming,
    resume,
  }: OffBarFacts,
): React.ReactNode {
  const hint = code === "TASK.OFF" ? "Turn on and resume" : "Resume session";
  return failure === null ? (
    <SessionOffBar
      code={code}
      resume={hint}
      disabledReason={disabledReason}
      resuming={resuming}
      onResume={resume}
    />
  ) : (
    <SessionFailedBar
      cause={failure.text}
      taskId={taskId}
      retry={hint}
      disabledReason={disabledReason}
      newDisabledReason={newDisabledReason}
      retrying={resuming}
      onRetry={resume}
    />
  );
}

function endedAreaOf(
  ending: PickedUpEnding | null,
  terminal: React.ReactNode,
): React.ReactNode {
  return ending === null ? null : (
    <SessionArea
      terminal={terminal}
      bar={<SessionEndedBar ending={ending} />}
    />
  );
}

export function SessionWorkContainer(slots: SessionSlots) {
  const taskId = useParams({
    from: "/_app/tasks/$taskId/sessions/$sessionId",
    select: (params) => params.taskId,
  });
  return (
    <TaskInSpace taskId={taskId}>
      <SessionWorkPage {...slots} />
    </TaskInSpace>
  );
}

function SessionWorkPage(slots: SessionSlots) {
  const { taskId, sessionId } = useParams({
    from: "/_app/tasks/$taskId/sessions/$sessionId",
  });
  const taskList = useTaskList();
  useEffect(() => awaitTerminalOf(sessionId), [sessionId]);
  if (taskList.data === undefined) {
    return taskList.isError ? (
      <WorkLine>{MESSAGES["TASKS.NOT_LOADED"].text}</WorkLine>
    ) : (
      <LoadingIndicator />
    );
  }
  const task = taskList.data.tasks.find((candidate) => candidate.id === taskId);
  const session = task?.sessions.find(
    (candidate) => candidate.id === sessionId,
  );
  if (task === undefined || session === undefined) {
    return <NotFound />;
  }
  return <SessionWork task={task} session={session} {...slots} />;
}

function SessionWork({
  task,
  session,
  terminal,
  kept,
}: SessionSlots & { task: Task; session: Session }) {
  const taskId = task.id;
  const sessionId = session.id;
  const { resuming, refusal, resume } = useResumeSession(taskId, sessionId);
  const newSessionBlock = useAnyAgentLaunchBlock();
  const agentLaunchBlock = useAgentLaunchBlock(session.agent);
  const agent = useAgentLabel(session.agent);
  const unknownAgent = useIsUnknownAgent(session.agent);
  const models = useAgentModels(session.agent);
  const waking = useSessionWaking(sessionId);
  const sessionFailed = useSessionsFailed([session]);
  const off = session.state === "off";
  const ending = pickedUpEndingOf(task);
  const worktreeMissing = useMissingWorktree(task) !== null;
  const phase = useOpenPhase(sessionId);
  useWakeAsked(sessionId, {
    answer: wakeAnswerOf({
      resumable: off && !session.conversationMissing && ending === null,
      blocked: agentLaunchBlock !== null,
      resuming,
    }),
    wake: resume,
  });
  const account = useSessionAccountBars({ task, session });
  const askThenResume = (): void => {
    account.askThen(resume);
  };
  const failure = failureOf({
    off,
    unknownAgent,
    taskOn: task.state === "on",
    sessionFailed,
    refusal,
    agent,
  });
  const barOf = (code: OffCode) =>
    offBarOf(code, {
      failure,
      taskId,
      disabledReason: agentLaunchBlock,
      newDisabledReason: newSessionBlock,
      resuming,
      resume: askThenResume,
    });
  const ended = endedAreaOf(ending, terminal);
  const conversationNotFound =
    session.state === "off" && session.conversationMissing ? (
      <ConversationNotFound
        title={session.title}
        agent={agent}
        taskId={task.id}
        disabledReason={agentLaunchBlock}
        retrying={resuming}
        onRetry={resume}
      />
    ) : null;
  return (
    <>
      <HeaderPortal slot="title">
        <SessionTitle
          taskId={task.id}
          taskTitle={task.title}
          session={session}
          hooksOff={models.data?.hooksOff === true}
        />
      </HeaderPortal>
      <HeaderPortal slot="actions">
        <AccountLabel
          agent={session.agent}
          space={task.orgId}
          sessionId={sessionId}
        />
        <TaskOpenIn taskId={taskId} />
      </HeaderPortal>
      <FlowStrip
        taskId={taskId}
        target={{ kind: "session", sessionId }}
        offersNextStep={!worktreeMissing}
        phase={phase?.shown}
      />
      {phase === null ? null : <PhaseAgents agents={phase.agents} />}
      <WorkSwitch
        task={task}
        session={{
          waking:
            waking && !off && account.waiting === null ? (
              <SessionArea terminal={kept} bar={<WakingBar />} />
            ) : null,
          newConversation:
            ending === null ? (
              <NewConversationLink
                taskId={task.id}
                disabledReason={newSessionBlock}
              />
            ) : null,
        }}
        off={
          ended ??
          conversationNotFound ?? (
            <SessionArea terminal={terminal} bar={barOf("TASK.OFF")} />
          )
        }
        ready={
          ended ??
          conversationNotFound ??
          (account.waiting === null ? (
            <SessionArea
              terminal={terminal}
              bar={off ? barOf("SESSION.OFF") : account.choice}
            />
          ) : (
            <SessionArea terminal={kept} bar={account.waiting} />
          ))
        }
      />
      <CommandQuestionBar place={{ kind: "session", sessionId }} />
      {account.dialog}
    </>
  );
}
