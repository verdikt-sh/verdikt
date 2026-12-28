import { Link } from "@tanstack/react-router";
import { ChevronRight, Split } from "lucide-react";

import { useAgentMark } from "~/api/agent.queries";
import { VariantDot } from "~/components/variant-dot";
import {
  AttentionMarks,
  useRowAttention,
} from "~/features/sidebar/components/attention-marks";
import { LaneEnd } from "~/features/sidebar/components/lane-end";
import { RowMark, useRowName } from "~/features/sidebar/components/row-agent";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { TASK_AGENT } from "~/lib/agents";
import { cn } from "~/lib/cn";

type VariantsRowProps = {
  row: Extract<TreeRow, { kind: "variants" }>;
  selected: boolean;
};

type VariantRowProps = {
  row: Extract<TreeRow, { kind: "variant" }>;
  selected: boolean;
};

const ROW =
  "group/row relative flex h-full cursor-pointer items-center gap-1 rounded-md pr-1.5 select-none hover:bg-sidebar-accent/60 aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground";

const LABEL = "min-w-0 truncate pl-0.5 text-row group-data-dim/row:opacity-65";

const ASIDE =
  "shrink-0 text-label text-muted-foreground group-data-dim/row:opacity-65";

export function VariantsRow({ row, selected }: VariantsRowProps) {
  const attention = useRowAttention(row.attention);
  return (
    <div
      id={`row-${row.key}`}
      data-row-key={row.key}
      role="treeitem"
      aria-level={row.level}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-expanded={row.expanded}
      aria-selected={selected}
      aria-label={row.aside === null ? row.label : `${row.label}, ${row.aside}`}
      data-dim={row.taskOff || undefined}
      data-sub={row.level === 4 || undefined}
      className={cn(ROW, "pl-5 data-sub:pl-9")}
    >
      <span
        data-chevron
        data-testid="chevron"
        aria-hidden="true"
        className="flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronRight className="size-3.5 transition-transform duration-100 group-aria-expanded/row:rotate-90" />
      </span>
      <span
        aria-hidden="true"
        className="flex size-4 shrink-0 items-center justify-center text-muted-foreground group-data-dim/row:opacity-65"
      >
        <Split className="size-3.5" />
      </span>
      <span className={cn(LABEL, "flex-1")}>{row.label}</span>{" "}
      {row.aside !== null && <span className={ASIDE}>{row.aside}</span>}
      <AttentionMarks attention={attention} />
    </div>
  );
}

function VariantLabel({ row }: { row: VariantRowProps["row"] }) {
  const className = cn(LABEL, "outline-none after:absolute after:inset-0");
  const { open } = row;
  if (open === null) return <span className={LABEL}>{row.label}</span>;
  return open.kind === "session" ? (
    <Link
      to="/tasks/$taskId/sessions/$sessionId"
      params={{ taskId: row.taskId, sessionId: open.sessionId }}
      tabIndex={-1}
      draggable={false}
      className={className}
    >
      {row.label}
    </Link>
  ) : (
    <Link
      to="/tasks/$taskId/runs/$runId/steps/$seq"
      params={{ taskId: row.taskId, runId: row.runId, seq: String(open.seq) }}
      tabIndex={-1}
      draggable={false}
      className={className}
    >
      {row.label}
    </Link>
  );
}

export function VariantRow({ row, selected }: VariantRowProps) {
  const mark = useAgentMark(row.agent ?? TASK_AGENT);
  const played = row.agent !== null || row.open?.kind === "session";
  const name = useRowName(row);
  const attention = useRowAttention(row.attention);
  return (
    <div
      id={`row-${row.key}`}
      data-row-key={row.key}
      role="treeitem"
      aria-level={row.level + 1}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-selected={selected}
      aria-label={
        row.worktree === null
          ? `${name}, ${row.mark}`
          : `${name}, ${row.worktree} worktree, ${row.mark}`
      }
      data-dim={row.taskOff || undefined}
      data-sub={row.level === 4 || undefined}
      className={cn(ROW, "pl-14 data-sub:pl-18")}
    >
      <span className="flex size-4 shrink-0 items-center justify-center group-data-dim/row:opacity-65">
        {row.colour !== null && <VariantDot colour={row.colour} />}
      </span>
      <span className="flex min-w-0 grow">
        <VariantLabel row={row} />
      </span>{" "}
      {row.worktree === null ? (
        <span className={cn(ASIDE, "min-w-0 shrink-9999 truncate")}>
          {row.mark}
        </span>
      ) : (
        <LaneEnd worktree={row.worktree} />
      )}
      <RowMark mark={played ? mark : null} />
      <AttentionMarks attention={attention} />
    </div>
  );
}
