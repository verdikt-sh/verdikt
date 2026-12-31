import { Link } from "@tanstack/react-router";

import { OccurrenceMark } from "~/components/occurrence-mark";
import { StatusGlyph } from "~/components/status-glyph";
import { AttentionMarks } from "~/features/sidebar/components/attention-marks";
import { useTasksAttention } from "~/features/sidebar/hooks/use-tasks-attention";
import { RUNS_MARK_STATUS } from "~/features/sidebar/lib/automation-rows";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { occurrenceStamp } from "~/lib/occurrence-title";
import { occurrenceMark, occurrenceText } from "~/lib/occurrence-words";
import { waitingName } from "~/lib/unread-label";

type OccurrenceRowProps = {
  row: Extract<TreeRow, { kind: "occurrence" }>;
  selected: boolean;
  menu: boolean;
};

const NAME =
  "min-w-0 flex-1 cursor-pointer truncate pl-0.5 outline-none group-data-dim/row:opacity-65 after:absolute after:inset-0";

export function OccurrenceRow({ row, selected, menu }: OccurrenceRowProps) {
  const { occurrence, task } = row;
  const run = occurrenceStamp(occurrence);
  const mark = occurrenceMark(occurrence);
  const text = occurrenceText(occurrence);
  const attention = useTasksAttention(row.waits);
  const name = [
    run,
    text,
    ...(row.off ? ["off"] : []),
    ...(attention.waitCount > 0 ? [waitingName(attention.waiting)] : []),
  ];
  const link = {
    title: run,
    tabIndex: -1,
    draggable: false,
    className: NAME,
  } as const;
  return (
    <div
      id={`row-${row.key}`}
      data-row-key={row.key}
      role="treeitem"
      aria-level={2}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-selected={selected}
      aria-label={name.join(", ")}
      data-dim={row.off || undefined}
      data-menu={menu || undefined}
      className="group/row relative flex h-full cursor-pointer items-center gap-1 rounded-md pr-1.5 pl-10 text-row select-none hover:bg-sidebar-accent/60 data-menu:bg-sidebar-accent/60 aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground"
    >
      <span className="flex size-4 shrink-0 items-center justify-center group-data-dim/row:opacity-65">
        {mark === "done" || mark === "passed" ? (
          <OccurrenceMark mark={mark} label={text} />
        ) : (
          <StatusGlyph status={RUNS_MARK_STATUS[mark]} name={text} />
        )}
      </span>
      {task === null ? (
        <Link
          to="/automations/$automationId/runs/$occurrenceId"
          params={{
            automationId: occurrence.automationId,
            occurrenceId: occurrence.id,
          }}
          {...link}
        >
          {run}
        </Link>
      ) : (
        <Link to="/tasks/$taskId" params={{ taskId: task.id }} {...link}>
          {run}
        </Link>
      )}
      {row.off && (
        <span
          aria-hidden="true"
          className="shrink-0 rounded-sm border px-1.5 text-label text-muted-foreground"
        >
          off
        </span>
      )}
      <AttentionMarks attention={attention} />
    </div>
  );
}
