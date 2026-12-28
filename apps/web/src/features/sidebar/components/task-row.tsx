import { TASK_TITLE_LENGTH } from "@repo/sdk/task-title";
import { Link } from "@tanstack/react-router";
import { ChevronRight, CloudOff, FolderGit2, GripVertical } from "lucide-react";

import { useTaskUnreadComments } from "~/api/comment.queries";
import { useTaskHasUnsent } from "~/api/unsent.queries";
import { CreatorAvatar } from "~/components/creator-avatar";
import { Input } from "~/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import {
  AttentionMarks,
  needsYou,
  type RowAttention,
  useRowAttention,
} from "~/features/sidebar/components/attention-marks";
import type { DropLine } from "~/features/sidebar/lib/tree-drop";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { useRenameField } from "~/hooks/use-rename-field";
import { MESSAGES } from "~/lib/messages";
import { isPickedUp, pickedUpEndOf } from "~/lib/picked-up-task";
import { type Waiting, waitingCount, waitingName } from "~/lib/unread-label";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

type TaskRowProps = {
  row: Extract<TreeRow, { kind: "task" }>;
  selected: boolean;
  dragging: boolean;
  drop: DropLine["edge"] | null;
  menu: boolean;
  renaming: boolean;
  onRename: (title: string) => void;
  onRenameEnd: () => void;
};

type Mark = "off" | "archived" | "removed";

const MARK_NAMES = {
  off: "TASK.OFF_NAME",
  archived: "PICKED_UP.ARCHIVED_NAME",
  removed: "PICKED_UP.GONE_NAME",
} as const satisfies Record<Mark, keyof typeof MESSAGES>;

function stopPropagation(event: React.SyntheticEvent): void {
  event.stopPropagation();
}

function titleNameOf(row: TaskRowProps["row"]): string {
  if (row.worktreeFailed) {
    return MESSAGES["TASK.WORKTREE_FAILED_NAME"].text.replace(
      "{title}",
      () => row.task.title,
    );
  }
  const marked = markOf(row);
  return marked === null
    ? row.task.title
    : MESSAGES[MARK_NAMES[marked]].text.replace(
        "{title}",
        () => row.task.title,
      );
}

function worksInCheckout({ task }: TaskRowProps["row"]): boolean {
  return task.worktree.kind === "checkout";
}

function nameOf(row: TaskRowProps["row"], waiting: Waiting): string {
  const title = worksInCheckout(row)
    ? MESSAGES["RUN_PLACE.CHECKOUT_NAME"].text.replace("{title}", () =>
        titleNameOf(row),
      )
    : titleNameOf(row);
  return waitingCount(waiting) > 0
    ? `${title}, ${waitingName(waiting)}`
    : title;
}

function markOf(row: TaskRowProps["row"]): Mark | null {
  const end = pickedUpEndOf(row.task);
  if (end !== null) return end === "gone" ? "removed" : "archived";
  return row.off ? "off" : null;
}

function useAttention(row: TaskRowProps["row"]): RowAttention {
  return useRowAttention(
    { ...row.steps, sessions: row.task.sessions },
    {
      comments: useTaskUnreadComments(row.task.id),
      worktreeFailed: row.worktreeFailed,
    },
  );
}

export function TaskRow({
  row,
  selected,
  dragging,
  drop,
  menu,
  renaming,
  onRename,
  onRenameEnd,
}: TaskRowProps) {
  const { ref, onBlur, onKeyDown } = useRenameField({
    renaming,
    onRename,
    onClose: onRenameEnd,
  });
  const attention = useAttention(row);
  const needed = needsYou(attention);
  const mark = markOf(row);
  const notSent = useTaskHasUnsent(row.task.id);
  const movable = !isPickedUp(row.task);
  return (
    <div
      id={`row-${row.key}`}
      data-row-key={row.key}
      role="treeitem"
      aria-level={1}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-expanded={row.expanded}
      aria-selected={selected}
      aria-label={
        notSent
          ? `${nameOf(row, attention.waiting)}, ${UNSENT_TEXTS.inTask}`
          : nameOf(row, attention.waiting)
      }
      draggable={movable && !renaming}
      data-dragging={dragging || undefined}
      data-drop-before={drop === "top" || undefined}
      data-drop-after={drop === "bottom" || undefined}
      data-needs-you={needed || undefined}
      data-off={row.off || undefined}
      data-dim={mark !== null || undefined}
      data-menu={menu || undefined}
      className="group/row relative flex h-full cursor-pointer items-center gap-1 rounded-md pr-1.5 pl-3 text-item select-none hover:bg-sidebar-accent/60 data-menu:bg-sidebar-accent/60 aria-selected:bg-sidebar-accent aria-selected:text-sidebar-accent-foreground data-dragging:opacity-40 data-drop-after:after:absolute data-drop-after:after:inset-x-1 data-drop-after:after:-bottom-px data-drop-after:after:h-0.5 data-drop-after:after:rounded-full data-drop-after:after:bg-ring data-drop-before:before:absolute data-drop-before:before:inset-x-1 data-drop-before:before:-top-px data-drop-before:before:h-0.5 data-drop-before:before:rounded-full data-drop-before:before:bg-ring"
    >
      {movable && (
        <span
          aria-hidden="true"
          className="absolute top-1/2 left-0 flex h-4 w-3 -translate-y-1/2 cursor-grab items-center justify-center text-muted-foreground/60 opacity-0 transition-opacity duration-100 group-hover/row:opacity-100"
        >
          <GripVertical className="size-3" />
        </span>
      )}
      <span
        data-chevron
        aria-hidden="true"
        className="relative z-10 flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground group-data-dim/row:opacity-65 hover:text-foreground"
      >
        <ChevronRight className="size-3.5 transition-transform duration-100 group-aria-expanded/row:rotate-90" />
      </span>
      {renaming ? (
        <Input
          ref={ref}
          variant="row"
          aria-label="Task title"
          defaultValue={row.task.title}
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
        <Link
          to="/tasks/$taskId"
          params={{ taskId: row.task.id }}
          tabIndex={-1}
          draggable={false}
          className="min-w-0 flex-1 cursor-pointer truncate pl-0.5 outline-none group-data-dim/row:opacity-65 group-data-needs-you/row:font-semibold group-data-needs-you/row:text-foreground after:absolute after:inset-0"
        >
          {row.task.title}
        </Link>
      )}
      {worksInCheckout(row) && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              aria-hidden="true"
              className="relative z-10 shrink-0 text-muted-foreground group-data-dim/row:opacity-65"
            >
              <FolderGit2 className="size-3.5" />
            </span>
          </TooltipTrigger>
          <TooltipContent side="right">
            {MESSAGES["RUN_PLACE.CHECKOUT"].text}
          </TooltipContent>
        </Tooltip>
      )}
      {row.task.pickedUp !== null && (
        <CreatorAvatar
          name={row.task.pickedUp.memberName}
          size="xs"
          className="relative z-10 group-data-dim/row:opacity-65"
        />
      )}
      {mark !== null && (
        <span
          aria-hidden="true"
          className="shrink-0 rounded-sm border px-1.5 text-label text-muted-foreground"
        >
          {` ${mark}`}
        </span>
      )}
      {notSent && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              aria-hidden="true"
              className="relative z-10 shrink-0 text-muted-foreground"
            >
              <CloudOff className="size-3.5" />
            </span>
          </TooltipTrigger>
          <TooltipContent side="right">{UNSENT_TEXTS.inTask}</TooltipContent>
        </Tooltip>
      )}
      <AttentionMarks attention={attention} />
    </div>
  );
}
