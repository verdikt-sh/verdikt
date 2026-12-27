import { ChevronDown } from "lucide-react";

import { AutomationMark } from "~/features/sidebar/components/automation-mark";
import { WaitingMarks } from "~/features/sidebar/components/waiting-marks";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { formatCount } from "~/lib/number-format";

type GroupRowProps = {
  row: Extract<TreeRow, { kind: "group" }>;
  selected: boolean;
};

export function GroupRow({ row, selected }: GroupRowProps) {
  return (
    <div className="flex h-full items-end">
      <div
        id={`row-${row.key}`}
        data-row-key={row.key}
        role="treeitem"
        aria-level={1}
        aria-expanded={row.expanded}
        aria-selected={selected}
        className="group/row flex h-7 w-full cursor-pointer items-center gap-1 rounded-md pr-1.5 pl-2 text-label text-muted-foreground select-none hover:text-foreground aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground"
      >
        <span>{row.text}</span>{" "}
        <span className="tabular-nums">{formatCount(row.count)}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 -rotate-90 transition-transform duration-100 group-aria-expanded/row:rotate-0"
        />
        <span className="flex-1" />
        {row.waits !== null && <WaitingMarks waits={row.waits} />}
        {row.mark !== null && <AutomationMark mark={row.mark} />}
      </div>
    </div>
  );
}
