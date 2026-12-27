import { FolderGit2, RotateCcw } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { UploadingSpinner } from "~/components/uploading-spinner";
import {
  type ArchivedRow as ListRow,
  flowToName,
} from "~/features/archived/lib/archived-rows";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { writtenNameOf } from "~/lib/archived-conversation";
import { cn } from "~/lib/cn";
import type { Span } from "~/lib/match";
import { formatCount } from "~/lib/number-format";

type ItemRow = Exclude<ListRow, { kind: "label" }>;

export type RowRestore = {
  blockReason: string | null;
  underWay: readonly string[];
  onRestore: (row: ItemRow) => void;
};

const RESTORE_HINTS = {
  task: "Recreate the worktree, run launch and resume",
  checkout: "Go back to your checkout and resume",
  conversation: "Put it back in the menu and open it",
  session: "Put it back under its task and open it",
} as const;

const PLURAL = new Intl.PluralRules("en");

const GRID =
  "grid h-full grid-cols-[minmax(0,1fr)_auto_84px] items-center gap-3 border-b px-4 hover:bg-accent/50 @sm:grid-cols-[minmax(0,1fr)_80px_auto_84px] @2xl:grid-cols-[minmax(0,1fr)_96px_168px_84px_84px]";

const MARKS =
  "[&_mark]:bg-transparent [&_mark]:font-semibold [&_mark]:text-foreground";

function counted(count: number, noun: string): string {
  const word = PLURAL.select(count) === "one" ? noun : `${noun}s`;
  return `${formatCount(count)} ${word}`;
}

function contentsOf(row: ItemRow): string {
  if (row.kind !== "task") {
    return "Conversation kept";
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
    const { request } = row.conversation;
    return (
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="max-w-1/2 shrink-0 truncate font-mono">
          <Marked
            text={writtenNameOf(row.conversation)}
            marks={row.contextMarks}
          />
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

function hintOf(row: ItemRow): string {
  return row.kind === "task" && row.task.onCheckout
    ? RESTORE_HINTS.checkout
    : RESTORE_HINTS[row.kind];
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

function RestoreButton({
  row,
  restore,
}: {
  row: ItemRow;
  restore: RowRestore;
}) {
  const blocked = restore.blockReason !== null;
  const underWay = restore.underWay.includes(idOf(row));
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="xs"
          variant="outline"
          aria-disabled={blocked || underWay || undefined}
          aria-busy={underWay || undefined}
          onClick={() => {
            if (!blocked && !underWay) {
              restore.onRestore(row);
            }
          }}
        >
          {underWay ? <UploadingSpinner /> : <RotateCcw aria-hidden="true" />}
          Restore
        </Button>
      </TooltipTrigger>
      <TooltipContent>{restore.blockReason ?? hintOf(row)}</TooltipContent>
    </Tooltip>
  );
}

export function ArchivedRow({
  row,
  restore,
}: {
  row: ItemRow;
  restore: RowRestore;
}) {
  const now = useNow();
  const { place, archivedAt } = whereOf(row);

  return (
    <div role="listitem" className="@container h-full">
      <div className={cn(GRID, MARKS, "text-item")}>
        <NameCell row={row} />
        <span className="hidden min-w-0 items-center gap-1.5 text-note-muted @sm:flex">
          <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{place}</span>
        </span>
        <span className="hidden truncate text-note-muted @2xl:block">
          {contentsOf(row)}
        </span>
        <span
          title="Archived"
          className="text-right text-note-muted tabular-nums"
        >
          {formatAge(new Date(archivedAt), now)}
        </span>
        <span className="flex justify-end">
          <RestoreButton row={row} restore={restore} />
        </span>
      </div>
    </div>
  );
}
