import { Link } from "@tanstack/react-router";
import { ArrowRightLeft, ChevronRight } from "lucide-react";

import { useRunPausing } from "~/api/flow.mutations";
import { RunGlyph } from "~/components/run-glyph";
import {
  AttentionMarks,
  useRowAttention,
} from "~/features/sidebar/components/attention-marks";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { runNumberLabel } from "~/lib/run-again";
import { stopOffered } from "~/lib/run-control";
import { runLook } from "~/lib/run-look";
import { stepPlace } from "~/lib/run-status";
import { runGraphLink } from "~/lib/task-view-search";

type RunRowProps = {
  row: Extract<TreeRow, { kind: "run" }>;
  selected: boolean;
  menu: boolean;
  drop: "bottom" | null;
};

export function RunRow({ row, selected, menu, drop }: RunRowProps) {
  const name = `/${row.run.flowName}`;
  const pausing = useRunPausing(row.run.runId);
  const look = runLook(pausing ? { ...row.run, paused: true } : row.run);
  const place = stopOffered(row.run)
    ? stepPlace(row.run.stepIndex, row.run.stepCount)
    : look.label.toLowerCase();
  const attention = useRowAttention(row.attention);
  return (
    <div
      id={`row-${row.key}`}
      data-row-key={row.key}
      role="treeitem"
      aria-level={2}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-expanded={row.expanded}
      aria-selected={selected}
      data-menu={menu || undefined}
      data-dim={row.taskOff || undefined}
      data-drop-after={drop === "bottom" || undefined}
      className="group/row relative flex h-full cursor-pointer items-center gap-1 rounded-md pr-2 pl-4 text-row select-none hover:bg-sidebar-accent/60 data-menu:bg-sidebar-accent/60 aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground data-drop-after:after:absolute data-drop-after:after:inset-x-1 data-drop-after:after:-bottom-px data-drop-after:after:h-0.5 data-drop-after:after:rounded-full data-drop-after:after:bg-ring"
    >
      <span
        data-chevron
        data-testid="chevron"
        aria-hidden="true"
        className="relative z-10 flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronRight className="size-3.5 transition-transform duration-100 group-aria-expanded/row:rotate-90" />
      </span>
      <ArrowRightLeft
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground group-data-dim/row:opacity-65"
      />
      <Link
        {...runGraphLink(row.run)}
        tabIndex={-1}
        draggable={false}
        className="min-w-0 flex-1 cursor-pointer truncate pl-0.5 outline-none group-data-dim/row:opacity-65 after:absolute after:inset-0"
      >
        <span className="sr-only">Flow</span> {name}
      </Link>{" "}
      {look.glyph === "paused" && <RunGlyph look={look} />}
      <span className="shrink-0 text-label text-muted-foreground tabular-nums">
        {row.numbered ? `${runNumberLabel(row.run.number)} · ` : null}
        {place}
      </span>
      <AttentionMarks attention={attention} />
    </div>
  );
}
