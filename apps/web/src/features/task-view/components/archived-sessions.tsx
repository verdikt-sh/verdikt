import type { Amount } from "@repo/sdk";
import type { ArchivedTaskSession } from "@repo/sdk/archive";
import { Link } from "@tanstack/react-router";
import { ChevronRight, SquareTerminal } from "lucide-react";

import { useAgentNames } from "~/api/agent.queries";
import { useTaskCost } from "~/api/cost.queries";
import { PageSection } from "~/components/app-shell/page";
import { RowAmount } from "~/components/row-amount";
import {
  LostConversations,
  type TaskConversations,
} from "~/features/task-view/components/lost-conversations";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { archivedTaskSessionLink } from "~/lib/archived-link";
import { cn } from "~/lib/cn";
import {
  type ConversationPlace,
  lossOf,
  opensAt,
} from "~/lib/conversation-place";
import { formatCount } from "~/lib/format";
import { sessionAmount } from "~/lib/task-amount";

const ROW = "flex h-10 items-center gap-2.5 border-b px-3 text-item";

function SessionRow({
  taskId,
  session,
  place,
  amount,
}: {
  taskId: string;
  session: ArchivedTaskSession;
  place: ConversationPlace;
  amount: Amount | null;
}) {
  const agentNameOf = useAgentNames();
  const opens = opensAt(place);
  const now = useNow();
  const content = (
    <>
      <SquareTerminal
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      <span className="min-w-0 flex-1 truncate">{session.title}</span>
      <span className="sr-only">{agentNameOf(session.agent)}</span>
      <RowAmount amount={amount} />
      <span className="shrink-0 text-detail-muted tabular-nums">
        <span className="sr-only">Last activity </span>
        {formatAge(new Date(session.lastActiveAt), now)}
      </span>
      <span className="flex size-3.5 shrink-0">
        {opens && (
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 text-muted-foreground"
          />
        )}
      </span>
    </>
  );
  return opens ? (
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
  conversations,
}: {
  taskId: string;
  sessions: readonly ArchivedTaskSession[];
  conversations: TaskConversations;
}) {
  const cost = useTaskCost(taskId);
  if (sessions.length === 0) return null;
  const { places } = conversations;
  const placeOf = (id: string): ConversationPlace =>
    places.of.get(id) ?? "not-here";
  const shown = sessions.map(({ id }) => placeOf(id));
  return (
    <PageSection
      title="Sessions"
      titleRole="heading"
      description={
        <span className="text-count-muted">{formatCount(sessions.length)}</span>
      }
    >
      <LostConversations
        of="task"
        losses={shown.map(lossOf)}
        someOpen={shown.some(opensAt)}
        conversations={conversations}
        className="px-3 pb-2"
      />
      <ul className="border-t">
        {sessions
          .toSorted(
            (one, other) =>
              Date.parse(other.lastActiveAt) - Date.parse(one.lastActiveAt),
          )
          .map((session) => (
            <li key={session.id}>
              <SessionRow
                taskId={taskId}
                session={session}
                place={placeOf(session.id)}
                amount={sessionAmount(cost, session.id)}
              />
            </li>
          ))}
      </ul>
    </PageSection>
  );
}
