import { Link } from "@tanstack/react-router";

import { RestoreButton, type RestoredKind } from "~/components/restore-button";
import {
  Marked,
  RepoCell,
  RowGrid,
} from "~/features/archived/components/archived-row-cells";
import { RowLabels } from "~/features/archived/components/row-labels";
import {
  type ArchivedRow as ListRow,
  flowToName,
} from "~/features/archived/lib/archived-rows";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { writtenNameOf } from "~/lib/archived-conversation";
import {
  archivedConversationLink,
  archivedSessionLink,
  archivedTaskLink,
} from "~/lib/archived-link";
import { messageText } from "~/lib/message-text";
import { formatCount } from "~/lib/number-format";
import { THIS_DEVICE } from "~/lib/secret-place";

type ItemRow = Extract<ListRow, { kind: "task" | "conversation" | "session" }>;

export type RowRestore = {
  blockReason: string | null;
  underWay: readonly string[];
  onRestore: (row: ItemRow) => void;
  onRestoreRun: (task: { id: string; title: string }) => void;
};

const PLURAL = new Intl.PluralRules("en");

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
      return archivedConversationLink(row.conversation);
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
      <RowGrid>
        <span className="flex min-w-0 items-center gap-2">
          <Link
            {...linkOf(row)}
            className="min-w-0 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
          >
            <NameCell row={row} />
          </Link>
          {row.kind === "task" && <RowLabels labels={row.labels ?? []} />}
        </span>
        <RepoCell name={place} />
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
      </RowGrid>
    </div>
  );
}
