import type { ArchivedTaskSession } from "@repo/sdk/archive";
import { Link } from "@tanstack/react-router";
import { ChevronRight, SquareTerminal } from "lucide-react";

import { PageSection } from "~/components/app-shell/page";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { agentLabel } from "~/lib/agent";
import { archivedTaskSessionLink } from "~/lib/archived-link";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/format";

const ROW = "flex h-10 items-center gap-2.5 border-b px-3 text-item";

function SessionRow({
  taskId,
  session,
}: {
  taskId: string;
  session: ArchivedTaskSession;
}) {
  const now = useNow();
  const content = (
    <>
      <SquareTerminal
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      <span className="min-w-0 flex-1 truncate">{session.title}</span>
      <span className="sr-only">{agentLabel(session.agent)}</span>
      <span className="shrink-0 text-detail-muted tabular-nums">
        <span className="sr-only">Last activity </span>
        {formatAge(new Date(session.lastActiveAt), now)}
      </span>
      <span className="flex size-3.5 shrink-0">
        {session.hasConversation && (
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 text-muted-foreground"
          />
        )}
      </span>
    </>
  );
  return session.hasConversation ? (
    <Link
      {...archivedTaskSessionLink(taskId, session.id)}
      className={cn(
        ROW,
        "outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
      )}
    >
      {content}
    </Link>
  ) : (
    <div className={ROW}>{content}</div>
  );
}

export function ArchivedSessions({
  taskId,
  sessions,
}: {
  taskId: string;
  sessions: readonly ArchivedTaskSession[];
}) {
  if (sessions.length === 0) return null;
  return (
    <PageSection
      title="Sessions"
      titleRole="heading"
      description={
        <span className="text-count-muted">{formatCount(sessions.length)}</span>
      }
    >
      <ul className="border-t">
        {sessions
          .toSorted(
            (one, other) =>
              Date.parse(other.lastActiveAt) - Date.parse(one.lastActiveAt),
          )
          .map((session) => (
            <li key={session.id}>
              <SessionRow taskId={taskId} session={session} />
            </li>
          ))}
      </ul>
    </PageSection>
  );
}
