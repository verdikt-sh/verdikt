import { Link } from "@tanstack/react-router";
import { CalendarClock, ChevronRight } from "lucide-react";

import {
  AutomationMark,
  PausedMark,
} from "~/features/sidebar/components/automation-mark";
import { WaitingMarks } from "~/features/sidebar/components/waiting-marks";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { pauseNeed } from "~/lib/automation-state";
import { messageOf } from "~/lib/messages";

type AutomationRowProps = {
  row: Extract<TreeRow, { kind: "automation" }>;
  selected: boolean;
};

function pausedName({ automation, pause }: AutomationRowProps["row"]): string {
  if (pause === null) return messageOf("MARK.PAUSED_ONE").text;
  const need = pauseNeed({ ...automation, pause });
  return messageOf("MARK.PAUSED", {
    need: `${need.charAt(0).toLowerCase()}${need.slice(1)}`,
  }).text;
}

export function AutomationRow({ row, selected }: AutomationRowProps) {
  const { automation } = row;
  return (
    <div
      id={`row-${row.key}`}
      data-row-key={row.key}
      role="treeitem"
      aria-level={1}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-expanded={row.expanded ?? undefined}
      aria-selected={selected}
      className="group/row relative flex h-full cursor-pointer items-center gap-1 rounded-md pr-1.5 pl-3 text-item select-none hover:bg-sidebar-accent/60 aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground"
    >
      {row.expanded === null ? (
        <span aria-hidden="true" className="size-4 shrink-0" />
      ) : (
        <span
          data-chevron
          data-testid="chevron"
          aria-hidden="true"
          className="relative z-10 flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronRight className="size-3.5 transition-transform duration-100 group-aria-expanded/row:rotate-90" />
        </span>
      )}
      <CalendarClock
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      {row.saved ? (
        <Link
          to="/automations/$automationId"
          params={{ automationId: automation.id }}
          tabIndex={-1}
          draggable={false}
          className="min-w-0 flex-1 cursor-pointer truncate pl-0.5 outline-none after:absolute after:inset-0"
        >
          {automation.name}
        </Link>
      ) : (
        <span className="min-w-0 flex-1 truncate pl-0.5">
          {automation.name}
        </span>
      )}{" "}
      {row.waits !== null && <WaitingMarks waits={row.waits} />}{" "}
      {row.mark !== null && <AutomationMark mark={row.mark} />}{" "}
      {row.pause !== null && <PausedMark name={pausedName(row)} />}
    </div>
  );
}
