import type { LabelledTask } from "@repo/sdk";
import { type Label, labelText } from "@repo/sdk/label";
import { Pencil, Trash2, X } from "lucide-react";

import type { TaskLabels } from "~/api/label.queries";
import { LabelValues } from "~/components/app-shell/label-values";
import { LabelChip } from "~/components/label-chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { useChangeLabels } from "~/hooks/use-change-labels";
import { useLabelDialogActions } from "~/hooks/use-label-dialog";

type TaskLabel = LabelledTask["labels"][number];

export function labelTitle(label: TaskLabel): string {
  const text = labelText(label);
  switch (label.origin) {
    case "flow":
      return label.by === null ? text : `${text}, set by /${label.by}`;
    case "agent":
      return `${text}, set by the agent`;
    case "step":
    case "hand":
      return label.by === null ? text : `${text}, set by ${label.by}`;
  }
}

export function TaskLabelMenu({
  task: { taskId, space, nameable },
  label,
  onRemoving,
  onRenamed,
}: {
  task: TaskLabels;
  label: TaskLabel;
  onRemoving: () => void;
  onRenamed: (to: Label) => void;
}) {
  const { open } = useLabelDialogActions();
  const change = useChangeLabels(space);
  const { key, value } = label;
  const named = { taskId, orgId: space, label: { key, value } };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <LabelChip label={{ key, value }} title={labelTitle(label)} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        collisionPadding={8}
        className="w-auto max-w-72 min-w-44"
      >
        {value !== null && (
          <LabelValues
            label={{ key, value }}
            space={space}
            onChoose={(next) => {
              change({ taskId, set: [{ key, value: next }], remove: [] });
            }}
            onOther={() => {
              open({ kind: "task", taskId, typed: `${key}=` });
            }}
          />
        )}
        <DropdownMenuItem
          onSelect={() => {
            onRemoving();
            change({ taskId, set: [], remove: [key] });
          }}
        >
          <X aria-hidden="true" />
          Remove from this task
        </DropdownMenuItem>
        {nameable && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                open({ kind: "rename", ...named, onRenamed });
              }}
            >
              <Pencil aria-hidden="true" />
              <span className="truncate">Rename {value ?? key}…</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                open({ kind: "hide", ...named, onHiding: onRemoving });
              }}
            >
              <Trash2 aria-hidden="true" />
              Remove everywhere…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
