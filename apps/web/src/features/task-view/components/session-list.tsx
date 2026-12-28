import type { Amount, Session, TaskCost, TaskRun } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { Plus, Workflow } from "lucide-react";

import { useAgentMark } from "~/api/agent.queries";
import { AgentMark } from "~/components/agent-mark";
import { PageSection } from "~/components/app-shell/page";
import { RowAmount } from "~/components/row-amount";
import { StatusGlyph } from "~/components/status-glyph";
import { TaskStateDot } from "~/components/task-state-dot";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useSessionStatus } from "~/hooks/use-session-statuses";
import { formatAge } from "~/lib/age";
import { formatCount, type Noun, pluralOf } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { newSessionLabel } from "~/lib/new-session-label";
import { endedNoteOf, type PickedUpEnding } from "~/lib/picked-up-task";
import { formatSessions, standaloneSessions } from "~/lib/run-sessions";
import { askWake } from "~/lib/session-wake";
import { sessionAmount } from "~/lib/task-amount";
import { askTerminalOf } from "~/lib/terminal-focus";

type SessionListProps = {
  taskId: string;
  sessions: readonly Session[];
  taskOff: boolean;
  newSessionDisabledReason: string | null;
  ended: PickedUpEnding | null;
  runs: readonly TaskRun[];
  shown: TaskRun | null;
  now: Date;
  standalone: boolean;
  note: string | null;
  cost: TaskCost | null;
};

const IS: Noun = { one: "is", other: "are" };

function byLatestActivity(sessions: readonly Session[]): Session[] {
  return sessions.toSorted(
    (a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt),
  );
}

export function SessionList({
  taskId,
  sessions: all,
  taskOff,
  newSessionDisabledReason,
  ended,
  runs,
  shown,
  now,
  standalone,
  note,
  cost,
}: SessionListProps) {
  const sessions = standaloneSessions(all, runs);
  const inFlow = all.length - sessions.length;
  return (
    <PageSection
      title="Sessions"
      titleRole="heading"
      description={
        <span className="text-count-muted">{formatCount(sessions.length)}</span>
      }
    >
      <div className="@container/sessions">
        {sessions.length > 0 && (
          <ul className="divide-y overflow-hidden rounded-lg border @min-[560px]/sessions:grid @min-[560px]/sessions:grid-cols-[repeat(auto-fill,minmax(260px,1fr))] @min-[560px]/sessions:gap-2 @min-[560px]/sessions:divide-y-0 @min-[560px]/sessions:overflow-visible @min-[560px]/sessions:rounded-none @min-[560px]/sessions:border-0">
            {byLatestActivity(sessions).map((session) => (
              <li
                key={session.id}
                className="@min-[560px]/sessions:overflow-hidden @min-[560px]/sessions:rounded-lg @min-[560px]/sessions:border"
              >
                <SessionLine
                  taskId={taskId}
                  session={session}
                  amount={sessionAmount(cost, session.id)}
                  off={taskOff || session.state === "off"}
                  now={now}
                />
              </li>
            ))}
          </ul>
        )}
        {shown !== null && inFlow > 0 && (
          <InFlow count={inFlow} flowName={shown.flowName} />
        )}
        {ended === null ? (
          <>
            <NewSessionButton
              taskId={taskId}
              label={newSessionLabel(standalone)}
              disabledReason={newSessionDisabledReason}
            />
            {note !== null && <p className="mt-2 text-note-muted">{note}</p>}
            {taskOff && (
              <p className="mt-2 text-note-muted">
                {MESSAGES["SESSIONS.TASK_OFF"].text}
              </p>
            )}
          </>
        ) : (
          <p className="mt-2 text-note-muted">{endedNoteOf(ended)}</p>
        )}
      </div>
    </PageSection>
  );
}

function SessionLine({
  taskId,
  session,
  amount,
  off,
  now,
}: {
  taskId: string;
  session: Session;
  amount: Amount | null;
  off: boolean;
  now: Date;
}) {
  const status = useSessionStatus(session);
  const mark = useAgentMark(session.agent);
  return (
    <Link
      to="/tasks/$taskId/sessions/$sessionId"
      params={{ taskId, sessionId: session.id }}
      data-off={off || undefined}
      onClick={() => {
        askTerminalOf(session.id);
        askWake(session.id);
      }}
      className="group/session flex h-10 items-center gap-2.5 px-3 text-item hover:bg-accent/50"
    >
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        {status === "idle" ? (
          <>
            <TaskStateDot state={off ? "off" : "on"} tone="session" />
            <span className="sr-only">{off ? "Off" : "On"}</span>
          </>
        ) : (
          <StatusGlyph status={status} />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate group-data-off/session:text-muted-foreground">
        {session.title}
      </span>
      <AgentMark mark={mark} name="shown" className="text-detail-muted" />
      <RowAmount amount={amount} />
      <span className="min-w-7 shrink-0 text-right text-detail-muted tabular-nums">
        <span className="sr-only">Last activity </span>
        {formatAge(new Date(session.lastActiveAt), now)}
      </span>
    </Link>
  );
}

function InFlow({ count, flowName }: { count: number; flowName: string }) {
  return (
    <p className="mt-2 flex items-center gap-1.5 text-note-muted">
      <Workflow aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0">
        {formatSessions(count)} of{" "}
        <span className="font-mono">/{flowName}</span> {pluralOf(count, IS)} in
        the flow
      </span>
    </p>
  );
}

function NewSessionButton({
  taskId,
  label,
  disabledReason,
}: {
  taskId: string;
  label: string;
  disabledReason: string | null;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {disabledReason === null ? (
          <Button
            asChild
            variant="outline"
            size="sm"
            className="mt-2 w-full @min-[560px]/sessions:w-auto"
          >
            <Link to="/tasks/$taskId/new-session" params={{ taskId }}>
              <Plus aria-hidden="true" />
              {label}
            </Link>
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="mt-2 w-full @min-[560px]/sessions:w-auto"
            aria-disabled={true}
          >
            <Plus aria-hidden="true" />
            {label}
          </Button>
        )}
      </TooltipTrigger>
      <TooltipContent>{disabledReason ?? label}</TooltipContent>
    </Tooltip>
  );
}
