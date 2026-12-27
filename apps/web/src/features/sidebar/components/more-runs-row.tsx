import { Link } from "@tanstack/react-router";

import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { formatCount } from "~/lib/number-format";

type MoreRunsRowProps = {
  row: Extract<TreeRow, { kind: "more-runs" }>;
  selected: boolean;
};

export function MoreRunsRow({ row, selected }: MoreRunsRowProps) {
  return (
    <div
      id={`row-${row.key}`}
      data-row-key={row.key}
      role="treeitem"
      aria-level={2}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-selected={selected}
      className="relative flex h-full cursor-pointer items-center rounded-md pr-1.5 pl-15 text-row-muted select-none hover:bg-sidebar-accent/60 hover:text-foreground aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground"
    >
      <Link
        to="/automations/$automationId"
        params={{ automationId: row.automationId }}
        tabIndex={-1}
        draggable={false}
        className="min-w-0 flex-1 cursor-pointer truncate pl-0.5 outline-none after:absolute after:inset-0"
      >
        {formatCount(row.count)} more <span className="sr-only">runs</span>
      </Link>
    </div>
  );
}
