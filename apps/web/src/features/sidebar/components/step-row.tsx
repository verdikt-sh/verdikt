import { Link } from "@tanstack/react-router";

import { StatusGlyph } from "~/components/status-glyph";
import { RowAgent } from "~/features/sidebar/components/row-agent";
import { namedWithAgent, type TreeRow } from "~/features/sidebar/lib/tree-rows";
import { statusLook } from "~/lib/run-status";

type StepRowProps = {
  row: Extract<TreeRow, { kind: "step" }>;
  selected: boolean;
  drop: "bottom" | null;
};

export function StepRow({ row, selected, drop }: StepRowProps) {
  const name = namedWithAgent(row);
  return (
    <div
      id={`row-${row.key}`}
      data-row-key={row.key}
      role="treeitem"
      aria-level={3}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-selected={selected}
      aria-label={row.kept ? `${name}, kept` : name}
      data-dim={row.taskOff || undefined}
      data-drop-after={drop === "bottom" || undefined}
      className="group/row relative flex h-full cursor-pointer items-center gap-1 rounded-md pr-1.5 pl-10 select-none hover:bg-sidebar-accent/60 aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground data-drop-after:after:absolute data-drop-after:after:inset-x-1 data-drop-after:after:-bottom-px data-drop-after:after:h-0.5 data-drop-after:after:rounded-full data-drop-after:after:bg-ring"
    >
      <span className="flex size-4 shrink-0 items-center justify-center group-data-dim/row:opacity-65">
        <StatusGlyph status={statusLook(row.step.status).glyph} />
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1">
        <Link
          to="/tasks/$taskId/runs/$runId/steps/$seq"
          params={{
            taskId: row.taskId,
            runId: row.runId,
            seq: String(row.step.seq),
          }}
          tabIndex={-1}
          draggable={false}
          className="min-w-0 cursor-pointer truncate pl-0.5 text-row outline-none group-data-dim/row:opacity-65 after:absolute after:inset-0"
        >
          {row.label}
        </Link>
        <RowAgent agent={row.agent} />
      </span>
      {row.kept ? (
        <span className="shrink-0 text-label text-muted-foreground group-data-dim/row:opacity-65">
          kept
        </span>
      ) : null}
    </div>
  );
}
