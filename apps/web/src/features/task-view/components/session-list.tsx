import type { Session } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { PageSection } from "~/components/app-shell/page";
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
import { formatCount } from "~/lib/format";
import { MESSAGES, messageOf } from "~/lib/messages";
import type { PickedUpEnd } from "~/lib/picked-up-task";
import { askWake } from "~/lib/session-wake";

type SessionListProps = {
  taskId: string;
  sessions: readonly Session[];
  taskOff: boolean;
  newSessionDisabledReason: string | null;
  ended: { state: PickedUpEnd; memberName: string } | null;
  now: Date;
};

const ENDED_NOTES = {
  archived: "PICKED_UP.ARCHIVED",
  gone: "PICKED_UP.GONE",
} as const satisfies Record<PickedUpEnd, keyof typeof MESSAGES>;

const NEW_SESSION = "New session";

function byLatestActivity(sessions: readonly Session[]): Session[] {
  return sessions.toSorted(
    (a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt),
  );
}

export function SessionList({
  taskId,
  sessions,
  taskOff,
  newSessionDisabledReason,
  ended,
  now,
}: SessionListProps) {
  return (
    <PageSection
      title="Sessions"
      titleRole="heading"
      description={
        <span className="text-count-muted">{formatCount(sessions.length)}</span>
      }
    >
      {sessions.length > 0 && (
        <ul className="overflow-hidden rounded-lg border">
          {byLatestActivity(sessions).map((session) => (
            <li key={session.id} className="border-b last:border-b-0">
              <SessionLine
                taskId={taskId}
                session={session}
                off={taskOff || session.state === "off"}
                now={now}
              />
            </li>
          ))}
        </ul>
      )}
      {ended === null ? (
        <>
          <NewSessionButton
            taskId={taskId}
            disabledReason={newSessionDisabledReason}
          />
          {taskOff && (
            <p className="mt-2 text-note-muted">
              {MESSAGES["SESSIONS.TASK_OFF"].text}
            </p>
          )}
        </>
      ) : (
        <p className="mt-2 text-note-muted">
          {
            messageOf(ENDED_NOTES[ended.state], {
              memberName: ended.memberName,
            }).text
          }
        </p>
      )}
    </PageSection>
  );
}

function SessionLine({
  taskId,
  session,
  off,
  now,
}: {
  taskId: string;
  session: Session;
  off: boolean;
  now: Date;
}) {
  const status = useSessionStatus(session);
  return (
    <Link
      to="/tasks/$taskId/sessions/$sessionId"
      params={{ taskId, sessionId: session.id }}
      data-off={off || undefined}
      onClick={() => {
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
      <span className="shrink-0 text-detail-muted tabular-nums">
        <span className="sr-only">Last activity </span>
        {formatAge(new Date(session.lastActiveAt), now)}
      </span>
    </Link>
  );
}

function NewSessionButton({
  taskId,
  disabledReason,
}: {
  taskId: string;
  disabledReason: string | null;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {disabledReason === null ? (
          <Button asChild variant="outline" size="sm" className="mt-2 w-full">
            <Link to="/tasks/$taskId/new-session" params={{ taskId }}>
              <Plus aria-hidden="true" />
              {NEW_SESSION}
            </Link>
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="mt-2 w-full"
            aria-disabled={true}
          >
            <Plus aria-hidden="true" />
            {NEW_SESSION}
          </Button>
        )}
      </TooltipTrigger>
      <TooltipContent>{disabledReason ?? NEW_SESSION}</TooltipContent>
    </Tooltip>
  );
}
