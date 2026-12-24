import { FolderGit2, RotateCcw } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import type { ArchivedRow as ListRow } from "~/features/archived/lib/archived-rows";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { cn } from "~/lib/cn";
import type { Span } from "~/lib/match";
import { formatCount } from "~/lib/number-format";

type ItemRow = Exclude<ListRow, { kind: "label" }>;

export type RowRestore = {
  blockReason: string | null;
  onRestore: (row: ItemRow) => void;
};

const RESTORE_HINTS = {
  task: "Recreate the worktree, run launch and resume",
  checkout: "Go back to your checkout and resume",
  session: "Put it back under its task and open it",
} as const;

const PLURAL = new Intl.PluralRules("en");

const GRID =
  "grid h-full grid-cols-[minmax(0,1fr)_96px_168px_84px_84px] items-center gap-3 border-b px-4 hover:bg-accent/50";

const MARKS =
  "[&_mark]:bg-transparent [&_mark]:font-semibold [&_mark]:text-foreground";

function counted(count: number, noun: string): string {
  const word = PLURAL.select(count) === "one" ? noun : `${noun}s`;
  return `${formatCount(count)} ${word}`;
}

function contentsOf(row: ItemRow): string {
  if (row.kind === "session") {
    return "Conversation kept";
  }
  const sessions = counted(row.task.sessionCount, "session");
  return row.task.documentCount === null
    ? sessions
    : `${sessions} · ${counted(row.task.documentCount, "document")}`;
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
    return (
      <span className="min-w-0 truncate">
        <Marked text={row.task.title} marks={row.nameMarks} />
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

function RestoreButton({
  row,
  restore,
}: {
  row: ItemRow;
  restore: RowRestore;
}) {
  const blocked = restore.blockReason !== null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="xs"
          variant="outline"
          aria-disabled={blocked || undefined}
          onClick={() => {
            if (!blocked) {
              restore.onRestore(row);
            }
          }}
        >
          <RotateCcw aria-hidden="true" />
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
  const item = row.kind === "task" ? row.task : row.session;

  return (
    <div role="listitem" className={cn(GRID, MARKS, "text-item")}>
      <NameCell row={row} />
      <span className="flex min-w-0 items-center gap-1.5 text-note-muted">
        <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="truncate">{item.repoName}</span>
      </span>
      <span className="truncate text-note-muted">{contentsOf(row)}</span>
      <span
        title="Archived"
        className="text-right text-note-muted tabular-nums"
      >
        {formatAge(new Date(item.archivedAt), now)}
      </span>
      <span className="flex justify-end">
        <RestoreButton row={row} restore={restore} />
      </span>
    </div>
  );
}
