import { Link } from "@tanstack/react-router";
import { FileText } from "lucide-react";
import type { ReactNode } from "react";

import { useCachedTaskSessions } from "~/api/task-list.queries";
import { Card } from "~/components/ui/card";
import { CardActivity } from "~/features/board/components/card-activity";
import { CardDocuments } from "~/features/board/components/card-documents";
import type { Warming } from "~/features/board/hooks/use-warm-on-point";
import { useBoardCard } from "~/features/board/stores/board";
import { useNow } from "~/hooks/use-now";
import { formatAgeOrDay } from "~/lib/age";
import { formatCount } from "~/lib/count";
import { useTaskLanding } from "~/lib/task-landing";

type BoardCardProps = {
  taskId: string;
  mine: boolean;
  warming: Warming;
  offline: boolean;
};

const LINK_CLASSES =
  "block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

function documentsOf(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "document" : "documents"}`;
}

function MyTaskLink({ taskId, body }: { taskId: string; body: ReactNode }) {
  const landing = useTaskLanding(taskId, useCachedTaskSessions(taskId));
  return (
    <Link {...landing} className={LINK_CLASSES}>
      {body}
    </Link>
  );
}

export function BoardCard({ taskId, mine, warming, offline }: BoardCardProps) {
  const card = useBoardCard(taskId);
  const now = useNow();
  if (card === undefined) {
    return null;
  }
  const changedAt = new Date(card.changedAt);
  const body = (
    <Card size="tile" edge="border" lift="hover">
      <span className="line-clamp-2 text-item wrap-break-word">
        {card.title}
      </span>
      <span className="flex items-center gap-2.5 text-detail-muted">
        <span className="flex shrink-0 items-center gap-1">
          <FileText aria-hidden="true" className="size-3" />
          {documentsOf(card.documents.count)}
        </span>
        {!mine && (
          <CardDocuments documents={card.documents} offline={offline} />
        )}
        <time
          dateTime={card.changedAt}
          title="Last modified"
          className="ml-auto shrink-0 text-detail tabular-nums"
        >
          {formatAgeOrDay(changedAt, now)}
        </time>
      </span>
      {card.activity !== null && <CardActivity activity={card.activity} />}
    </Card>
  );
  return mine ? (
    <MyTaskLink taskId={taskId} body={body} />
  ) : (
    <Link
      to="/board/tasks/$taskId"
      params={{ taskId }}
      className={LINK_CLASSES}
      onPointerEnter={() => {
        warming.onPoint(taskId);
      }}
      onPointerLeave={warming.onLeave}
      onFocus={() => {
        warming.onPoint(taskId);
      }}
      onBlur={warming.onLeave}
    >
      {body}
    </Link>
  );
}
