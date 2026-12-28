import { TASK_TITLE_LENGTH } from "@repo/sdk/task-title";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import { useAgentMark } from "~/api/agent.queries";
import { AgentIcon } from "~/components/agent-icon";
import { StatusGlyph } from "~/components/status-glyph";
import { Input } from "~/components/ui/input";
import { RowAgent, useRowName } from "~/features/sidebar/components/row-agent";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { useRenameField } from "~/hooks/use-rename-field";
import { useSessionStatus } from "~/hooks/use-session-statuses";
import { SESSION_STATUS_LOOK } from "~/lib/session-status";

type SessionRowProps = {
  row: Extract<TreeRow, { kind: "session" }>;
  selected: boolean;
  drop: "bottom" | null;
  menu: boolean;
  renaming: boolean;
  onRename: (title: string) => void;
  onRenameEnd: () => void;
  onRenamed: () => boolean;
};

function stopPropagation(event: React.SyntheticEvent): void {
  event.stopPropagation();
}

export function SessionRow({
  row,
  selected,
  drop,
  menu,
  renaming,
  onRename,
  onRenameEnd,
  onRenamed,
}: SessionRowProps) {
  const { id, title, state } = row.session;
  const { ref, onBlur, onKeyDown } = useRenameField({
    renaming,
    onRename,
    onClose: onRenameEnd,
    focusAfterEnter: onRenamed,
  });
  const status = useSessionStatus(row.session);
  const emphasis = SESSION_STATUS_LOOK[status].title;
  const off = state === "off";
  const name = useRowName(row);
  const mark = useAgentMark(row.session.agent);
  return (
    <div
      id={`row-${row.key}`}
      data-row-key={row.key}
      role="treeitem"
      aria-level={row.level}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-expanded={row.expanded ?? undefined}
      aria-selected={selected}
      aria-label={off ? `${name}, off` : name}
      data-off={(off && !row.taskOff) || undefined}
      data-dim={row.taskOff || undefined}
      data-raised={emphasis !== "none" || undefined}
      data-bold={emphasis === "bold" || undefined}
      data-drop-after={drop === "bottom" || undefined}
      data-menu={menu || undefined}
      data-nested={(row.level === 3 && row.expanded === null) || undefined}
      data-folds={row.expanded !== null || undefined}
      data-sub={row.level === 4 || undefined}
      className="group/row relative flex h-full cursor-pointer items-center gap-1 rounded-md pr-1.5 pl-6 select-none data-folds:pl-5 data-nested:pl-10 data-sub:pl-14 hover:bg-sidebar-accent/60 data-menu:bg-sidebar-accent/60 aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground data-off:not-aria-selected:text-muted-foreground data-drop-after:after:absolute data-drop-after:after:inset-x-1 data-drop-after:after:-bottom-px data-drop-after:after:h-0.5 data-drop-after:after:rounded-full data-drop-after:after:bg-ring"
    >
      {row.expanded === null ? null : (
        <span
          data-chevron
          data-testid="chevron"
          aria-hidden="true"
          className="relative z-10 flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronRight className="size-3.5 transition-transform duration-100 group-aria-expanded/row:rotate-90" />
        </span>
      )}
      <span className="flex size-4 shrink-0 items-center justify-center group-data-dim/row:opacity-65">
        <StatusGlyph status={status} />
      </span>
      {renaming ? (
        <Input
          ref={ref}
          variant="row"
          aria-label="Session title"
          defaultValue={title}
          maxLength={TASK_TITLE_LENGTH}
          onBlur={onBlur}
          onKeyDown={(event) => {
            event.stopPropagation();
            onKeyDown(event);
          }}
          onClick={stopPropagation}
          onDoubleClick={stopPropagation}
        />
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-1">
          <Link
            to="/tasks/$taskId/sessions/$sessionId"
            params={{ taskId: row.taskId, sessionId: id }}
            tabIndex={-1}
            draggable={false}
            className="min-w-0 cursor-pointer truncate pl-0.5 text-row outline-none group-data-bold/row:font-semibold group-data-dim/row:opacity-65 group-data-raised/row:text-foreground after:absolute after:inset-0"
          >
            {row.label}
          </Link>
          <RowAgent agent={row.agent} />
          {row.agent === null && mark !== null && (
            <span
              title={mark.label}
              className="ml-auto shrink-0 text-muted-foreground group-data-dim/row:opacity-65"
            >
              <AgentIcon path={mark.icon} className="size-3.5" />
              <span className="sr-only">{mark.shortLabel}</span>
            </span>
          )}
        </span>
      )}
    </div>
  );
}
