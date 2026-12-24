import { Link } from "@tanstack/react-router";

import { StatusGlyph } from "~/components/status-glyph";
import type { PhaseRow as PhaseTreeRow } from "~/features/sidebar/lib/phase-rows";
import { formatCounted, type Noun } from "~/lib/format";
import { phasePlace, WORKFLOW_STATUS_LOOK } from "~/lib/workflow-status";

type PhaseRowProps = {
  row: PhaseTreeRow;
  selected: boolean;
  drop: "bottom" | null;
};

const AGENT: Noun = { one: "agent", other: "agents" };

export function PhaseRow({ row, selected, drop }: PhaseRowProps) {
  const { phase } = row;
  const look = WORKFLOW_STATUS_LOOK[phase.status];
  const name = `${phase.title} · ${formatCounted(phase.agents.length, AGENT)}`;
  const place = phasePlace({ index: row.posInSet - 1, count: row.setSize });
  return (
    <div
      id={`row-${row.key}`}
      data-row-key={row.key}
      role="treeitem"
      aria-level={row.level}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-selected={selected}
      aria-label={`${name}, ${place}, ${look.label}`}
      data-dim={row.taskOff || undefined}
      data-drop-after={drop === "bottom" || undefined}
      className="group/row relative flex h-full cursor-pointer items-center gap-1 rounded-md pr-1.5 pl-14 select-none hover:bg-sidebar-accent/60 aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground data-drop-after:after:absolute data-drop-after:after:inset-x-1 data-drop-after:after:-bottom-px data-drop-after:after:h-0.5 data-drop-after:after:rounded-full data-drop-after:after:bg-ring"
    >
      <span className="flex size-4 shrink-0 items-center justify-center group-data-dim/row:opacity-65">
        <StatusGlyph status={look.glyph} />
      </span>
      <Link
        to="/tasks/$taskId/sessions/$sessionId"
        params={{ taskId: row.taskId, sessionId: row.sessionId }}
        search={{ phase: phase.index }}
        tabIndex={-1}
        draggable={false}
        className="min-w-0 flex-1 cursor-pointer truncate pl-0.5 text-row outline-none group-data-dim/row:opacity-65 after:absolute after:inset-0"
      >
        {name}
      </Link>{" "}
      <span className="shrink-0 text-label text-muted-foreground group-data-dim/row:opacity-65">
        {place}
      </span>
    </div>
  );
}
