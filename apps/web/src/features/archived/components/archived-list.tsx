import { VirtualList } from "~/components/virtual-list";
import { ArchivedAutomationRow } from "~/features/archived/components/archived-automation-row";
import {
  ArchivedRow,
  type RowRestore,
} from "~/features/archived/components/archived-row";
import { ArchivedRunRow } from "~/features/archived/components/archived-run-row";
import {
  archivedRowHeight,
  type ArchivedRow as ListRow,
} from "~/features/archived/lib/archived-rows";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/number-format";

type ArchivedListProps = {
  rows: readonly ListRow[];
  here: ReadonlySet<string> | null;
  restore: RowRestore;
  openAt: number;
  onScrolled: (offset: number) => void;
  onFold: (automationId: string, folded: boolean) => void;
};

const SECTIONS = {
  tasks: { text: "Tasks", name: "Archived tasks" },
  automations: { text: "Automations", name: "Archived automations" },
  runs: { text: "Flow runs", name: "Archived flow runs" },
  conversations: {
    text: "Flow conversations",
    name: "Archived flow conversations",
  },
  sessions: { text: "Sessions", name: "Archived sessions" },
} as const;

const NOTHING_KEPT: readonly string[] = [];

function rowKey(row: ListRow): string {
  switch (row.kind) {
    case "label":
      return `label-${row.section}`;
    case "task":
      return `task-${row.task.id}`;
    case "automation":
      return `automation-${row.automation.automationId}`;
    case "run":
      return `run-${row.automation.automationId}-${String(row.index)}`;
    case "conversation":
      return `conversation-${row.conversation.id}`;
    case "session":
      return `session-${row.session.id}`;
  }
}

function renderRow(
  row: ListRow,
  {
    here,
    restore,
    onFold,
  }: Pick<ArchivedListProps, "here" | "restore" | "onFold">,
): React.ReactNode {
  if (row.kind === "automation") {
    return <ArchivedAutomationRow row={row} onFold={onFold} />;
  }
  if (row.kind === "run") {
    return <ArchivedRunRow row={row} restore={restore} />;
  }
  if (row.kind !== "label") {
    return <ArchivedRow row={row} here={here} restore={restore} />;
  }
  const section = SECTIONS[row.section];
  return (
    <div
      role="listitem"
      className={cn("h-full border-b", !row.first && "pt-3")}
    >
      <div
        role="heading"
        aria-level={2}
        aria-label={section.name}
        className="flex h-full items-end gap-1.5 px-4 pb-1.5 text-label text-muted-foreground"
      >
        {section.text}{" "}
        <span className="font-normal text-muted-foreground/70 tabular-nums">
          {formatCount(row.count)}
        </span>
      </div>
    </div>
  );
}

export function ArchivedList({
  rows,
  here,
  restore,
  openAt,
  onScrolled,
  onFold,
}: ArchivedListProps) {
  return (
    <VirtualList
      rows={rows}
      rowKey={rowKey}
      rowHeight={archivedRowHeight}
      keepMounted={NOTHING_KEPT}
      keepVisible={null}
      renderRow={(row) => renderRow(row, { here, restore, onFold })}
      openAt={openAt}
      onScroll={(event) => {
        onScrolled(event.currentTarget.scrollTop);
      }}
      role="list"
      aria-label="Archived"
      className="min-h-0 flex-1 overflow-y-auto pb-10"
    />
  );
}
