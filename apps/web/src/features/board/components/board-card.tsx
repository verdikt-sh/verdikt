import { Link } from "@tanstack/react-router";
import { FileText, MessageSquare } from "lucide-react";
import type { ReactNode } from "react";

import { useCachedTaskSessions } from "~/api/task-list.queries";
import { OutputChipCached } from "~/components/app-shell/output-chips";
import { Card } from "~/components/ui/card";
import { CardActivity } from "~/features/board/components/card-activity";
import { useBoardCard } from "~/features/board/stores/board";
import { useNow } from "~/hooks/use-now";
import { formatAgeOrDay } from "~/lib/age";
import { formatCount } from "~/lib/count";
import { formatCounted } from "~/lib/format";
import {
  MORE_OUTPUTS,
  type OutputChipEntry,
  outputEntryKey,
} from "~/lib/output-chips";
import { useTaskLanding } from "~/lib/task-landing";

type BoardCardProps = {
  taskId: string;
  mine: boolean;
  outputs: readonly OutputChipEntry[];
};

const CARD_OUTPUTS = 2;

const LINK_CLASSES =
  "block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

function documentsOf(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "document" : "documents"}`;
}

function openCommentsOf(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "open comment" : "open comments"}`;
}

function MyTaskLink({ taskId, body }: { taskId: string; body: ReactNode }) {
  const landing = useTaskLanding(taskId, useCachedTaskSessions(taskId));
  return (
    <Link {...landing} className={LINK_CLASSES}>
      {body}
    </Link>
  );
}

function CardOutputs({ outputs }: { outputs: readonly OutputChipEntry[] }) {
  if (outputs.length === 0) return null;
  const rest = outputs.length - CARD_OUTPUTS;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {outputs.slice(0, CARD_OUTPUTS).map((entry) => (
        <OutputChipCached key={outputEntryKey(entry)} entry={entry} />
      ))}
      {rest > 0 && (
        <span
          role="img"
          aria-label={formatCounted(rest, MORE_OUTPUTS)}
          className="text-detail-muted tabular-nums"
        >
          {`+${formatCount(rest)}`}
        </span>
      )}
    </span>
  );
}

export function BoardCard({ taskId, mine, outputs }: BoardCardProps) {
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
        <span className="flex items-center gap-1">
          <FileText aria-hidden="true" className="size-3" />
          {documentsOf(card.documents)}
        </span>
        {card.openComments > 0 && (
          <span
            role="img"
            aria-label={openCommentsOf(card.openComments)}
            className="flex items-center gap-1 tabular-nums"
          >
            <MessageSquare aria-hidden="true" className="size-3" />
            {formatCount(card.openComments)}
          </span>
        )}
        <time
          dateTime={card.changedAt}
          title="Last modified"
          className="ml-auto text-detail tabular-nums"
        >
          {formatAgeOrDay(changedAt, now)}
        </time>
      </span>
      <CardOutputs outputs={outputs} />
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
    >
      {body}
    </Link>
  );
}
