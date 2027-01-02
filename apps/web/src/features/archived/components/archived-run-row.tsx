import { Link } from "@tanstack/react-router";

import { useArchivedRun } from "~/api/archive.queries";
import { OccurrenceMark } from "~/components/occurrence-mark";
import { RestoreButton } from "~/components/restore-button";
import type { RowRestore } from "~/features/archived/components/archived-row";
import {
  RepoCell,
  RowGrid,
} from "~/features/archived/components/archived-row-cells";
import type { ArchivedRow } from "~/features/archived/lib/archived-rows";
import { archivedRunText } from "~/features/archived/lib/archived-run-text";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { archivedTaskLink } from "~/lib/archived-link";
import { MESSAGES } from "~/lib/messages";
import { occurrenceStamp, occurrenceTitle } from "~/lib/occurrence-title";

type RunRow = Extract<ArchivedRow, { kind: "run" }>;

export function ArchivedRunRow({
  row: { automation, search, index },
  restore,
}: {
  row: RunRow;
  restore: RowRestore;
}) {
  const now = useNow();
  const { run, failed } = useArchivedRun({
    automationId: automation.automationId,
    search,
    index,
  });
  const task = run?.occurrence.task ?? null;
  if (failed) {
    return (
      <div
        role="listitem"
        className="flex h-full items-center border-b px-4 text-note-muted"
      >
        {MESSAGES["ARCHIVED.RUN_NOT_LOADED"].text}
      </div>
    );
  }
  if (run === null || task === null) {
    return <div role="listitem" aria-busy="true" className="h-full border-b" />;
  }
  const { namedAt, status } = run.occurrence;
  const at = new Date(namedAt);
  const name = occurrenceStamp(run.occurrence);
  const text = archivedRunText(run);
  return (
    <div role="listitem" className="@container h-full">
      <RowGrid>
        <Link
          {...archivedTaskLink(task.id)}
          className="flex min-w-0 items-center gap-1 pl-2 @sm:pl-11 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
        >
          <span title={name} className="truncate tabular-nums">
            {name}
          </span>
          {status === "failed" && (
            <span className="@2xl:hidden">
              <OccurrenceMark mark="failed" label={text} />
            </span>
          )}
        </Link>
        <RepoCell name={automation.repoName} />
        <span className="hidden truncate text-note-muted @2xl:block">
          {text}
        </span>
        <span className="text-right text-note-muted tabular-nums">
          {formatAge(at, now)}
        </span>
        <span className="relative flex justify-end">
          <RestoreButton
            kind="task"
            blockReason={restore.blockReason}
            underWay={restore.underWay.includes(task.id)}
            onRestore={() => {
              restore.onRestoreRun({
                id: task.id,
                title: occurrenceTitle({
                  ...run.occurrence,
                  automationName: automation.name,
                }),
              });
            }}
          />
        </span>
      </RowGrid>
    </div>
  );
}
