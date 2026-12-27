import { Link } from "@tanstack/react-router";
import { FolderGit2 } from "lucide-react";

import { RestoreButton, type RestoredKind } from "~/components/restore-button";
import {
  type ArchivedRow as ListRow,
  flowToName,
} from "~/features/archived/lib/archived-rows";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import {
  archivedFlowConversationLink,
  archivedSessionLink,
  archivedTaskLink,
} from "~/lib/archived-link";
import { cn } from "~/lib/cn";
import type { Span } from "~/lib/match";
import { messageText } from "~/lib/message-text";
import { formatCount } from "~/lib/number-format";
import { THIS_DEVICE } from "~/lib/secret-place";

type ItemRow = Exclude<ListRow, { kind: "label" }>;

export type RowRestore = {
  blockReason: string | null;
  underWay: readonly string[];
  onRestore: (row: ItemRow) => void;
};

const PLURAL = new Intl.PluralRules("en");

const GRID =
  "relative grid h-full grid-cols-[minmax(0,1fr)_auto_84px] items-center gap-3 border-b px-4 hover:bg-accent/50 @sm:grid-cols-[minmax(0,1fr)_80px_auto_84px] @2xl:grid-cols-[minmax(0,1fr)_96px_168px_84px_84px]";

const MARKS =
  "[&_mark]:bg-transparent [&_mark]:font-semibold [&_mark]:text-foreground";

function counted(count: number, noun: string): string {
  const word = PLURAL.select(count) === "one" ? noun : `${noun}s`;
  return `${formatCount(count)} ${word}`;
}

function contentsOf(
  row: ItemRow,
  here: ReadonlySet<string> | null,
): string | null {
  if (row.kind !== "task") {
    return here === null
      ? null
      : messageText(
          here.has(idOf(row))
            ? "ARCHIVED.CONVERSATION_KEPT"
            : "ARCHIVED.CONVERSATION_ELSEWHERE",
          { device: THIS_DEVICE.device },
        );
  }
  const sessions = counted(row.task.sessionCount, "session");
  return row.task.documentCount === null
    ? sessions
    : `${sessions} · ${counted(row.task.documentCount, "document")}`;
}

function whereOf(row: ItemRow): { place: string; archivedAt: string } {
  if (row.kind === "conversation") {
    return row.conversation;
  }
  const { repoName, archivedAt } = row.kind === "task" ? row.task : row.session;
  return { place: repoName, archivedAt };
}

function Marked({ text, marks }: { text: string; marks: readonly Span[] }) {
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (const [start, end] of marks) {
    if (start > from) {
      parts.push(text.slice(from, start));
    }
    parts.push(<mark key={start}>{text.slice(start, end)}</mark>);
    from = end;
  }
  parts.push(text.slice(from));
  return parts;
}

function NameCell({ row }: { row: ItemRow }) {
  if (row.kind === "task") {
    const flow = flowToName(row.task);
    return (
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="truncate">
          <Marked text={row.task.title} marks={row.nameMarks} />
        </span>
        {flow !== null && (
          <span className="max-w-1/2 shrink-0 truncate font-mono text-note-muted">
            <Marked text={flow} marks={row.contextMarks} />
          </span>
        )}
      </span>
    );
  }
  if (row.kind === "conversation") {
    const { flowName, request } = row.conversation;
    return (
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="max-w-1/2 shrink-0 truncate font-mono">
          <Marked text={`/${flowName}`} marks={row.contextMarks} />
        </span>
        <span className="min-w-0 truncate text-note-muted">
          <Marked text={request} marks={row.nameMarks} />
        </span>
      </span>
    );
  }
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="truncate">
        <Marked text={row.session.title} marks={row.nameMarks} />
      </span>
      <span className="min-w-0 shrink-2 truncate text-note-muted">
        in <Marked text={row.session.taskTitle} marks={row.contextMarks} />
      </span>
    </span>
  );
}

function kindOf(row: ItemRow): RestoredKind {
  return row.kind === "task" && row.task.onCheckout ? "checkout" : row.kind;
}

function idOf(row: ItemRow): string {
  switch (row.kind) {
    case "task":
      return row.task.id;
    case "conversation":
      return row.conversation.id;
    case "session":
      return row.session.id;
  }
}

function linkOf(row: ItemRow) {
  switch (row.kind) {
    case "task":
      return archivedTaskLink(row.task.id);
    case "conversation":
      return archivedFlowConversationLink(row.conversation.id);
    case "session":
      return archivedSessionLink(row.session.id);
  }
}

export function ArchivedRow({
  row,
  here,
  restore,
}: {
  row: ItemRow;
  here: ReadonlySet<string> | null;
  restore: RowRestore;
}) {
  const now = useNow();
  const { place, archivedAt } = whereOf(row);

  return (
    <div role="listitem" className="@container h-full">
      <div className={cn(GRID, MARKS, "text-item")}>
        <Link
          {...linkOf(row)}
          className="min-w-0 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
        >
          <NameCell row={row} />
        </Link>
        <span className="hidden min-w-0 items-center gap-1.5 text-note-muted @sm:flex">
          <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{place}</span>
        </span>
        <span className="hidden truncate text-note-muted @2xl:block">
          {contentsOf(row, here)}
        </span>
        <span
          title="Archived"
          className="text-right text-note-muted tabular-nums"
        >
          {formatAge(new Date(archivedAt), now)}
        </span>
        <span className="relative flex justify-end">
          <RestoreButton
            kind={kindOf(row)}
            blockReason={restore.blockReason}
            underWay={restore.underWay.includes(idOf(row))}
            onRestore={() => {
              restore.onRestore(row);
            }}
          />
        </span>
      </div>
    </div>
  );
}
