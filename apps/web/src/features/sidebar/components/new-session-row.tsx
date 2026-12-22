import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { newSessionLabel } from "~/lib/new-session-label";

type NewSessionRowProps = {
  row: Extract<TreeRow, { kind: "new-session" }>;
  selected: boolean;
  disabledReason: string | null;
  drop: "bottom" | null;
};

export function NewSessionRow({
  row,
  selected,
  disabledReason,
  drop,
}: NewSessionRowProps) {
  const disabled = disabledReason !== null;
  const label = newSessionLabel(row.standalone);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          id={`row-${row.key}`}
          data-row-key={row.key}
          role="treeitem"
          aria-level={2}
          aria-setsize={row.setSize}
          aria-posinset={row.posInSet}
          aria-selected={selected}
          aria-disabled={disabled || undefined}
          aria-label={label}
          data-drop-after={drop === "bottom" || undefined}
          className="group/row relative flex h-full cursor-pointer items-center gap-2 rounded-md pr-2 pl-6.25 text-row-muted select-none hover:bg-sidebar-accent/60 hover:text-sidebar-foreground aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground data-drop-after:after:absolute data-drop-after:after:inset-x-1 data-drop-after:after:-bottom-px data-drop-after:after:h-0.5 data-drop-after:after:rounded-full data-drop-after:after:bg-ring"
        >
          <Plus aria-hidden="true" className="size-3.5 shrink-0" />
          {disabled ? (
            <span className="min-w-0 flex-1 truncate">{label}</span>
          ) : (
            <Link
              to="/tasks/$taskId/new-session"
              params={{ taskId: row.taskId }}
              tabIndex={-1}
              draggable={false}
              className="min-w-0 flex-1 cursor-pointer truncate outline-none after:absolute after:inset-0"
            >
              {label}
            </Link>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right">{disabledReason ?? label}</TooltipContent>
    </Tooltip>
  );
}
