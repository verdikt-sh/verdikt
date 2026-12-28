import type { LabelledTask } from "@repo/sdk";
import type { Label } from "@repo/sdk/label";
import { useState } from "react";

import type { TaskLabels } from "~/api/label.queries";
import { AddLabelButton } from "~/components/app-shell/add-label-button";
import {
  labelTitle,
  TaskLabelMenu,
} from "~/components/app-shell/task-label-menu";
import { LabelChip } from "~/components/label-chip";
import { Button } from "~/components/ui/button";
import { useFocusAfterRemoval } from "~/hooks/use-focus-after-removal";
import { useLabelDialogActions } from "~/hooks/use-label-dialog";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/format";

const CHIPS_SHOWN = 10;

function TaskChip({
  task,
  label,
  onRemoving,
  onRenamed,
}: {
  task: TaskLabels;
  label: LabelledTask["labels"][number];
  onRemoving: () => void;
  onRenamed: (to: Label) => void;
}) {
  return (
    <span data-removable-chip={label.key} className="contents">
      {task.editable ? (
        <TaskLabelMenu
          task={task}
          label={label}
          onRemoving={onRemoving}
          onRenamed={onRenamed}
        />
      ) : (
        <LabelChip label={label} readOnly title={labelTitle(label)} />
      )}
    </span>
  );
}

function Chips({
  task,
  removing,
  renaming,
}: {
  task: TaskLabels;
  removing: (index: number) => void;
  renaming: (key: string) => void;
}) {
  const [unfolded, setUnfolded] = useState(false);
  const folds = task.labels.length > CHIPS_SHOWN + 1;
  const shown =
    folds && !unfolded ? task.labels.slice(0, CHIPS_SHOWN) : task.labels;
  return (
    <>
      {shown.map((label, index) => (
        <TaskChip
          key={label.key}
          task={task}
          label={label}
          onRemoving={() => {
            removing(index);
          }}
          onRenamed={({ key }) => {
            if (key !== label.key) {
              renaming(key);
            }
          }}
        />
      ))}
      {folds && (
        <Button
          variant="ghost-muted"
          size="label-chip"
          aria-expanded={unfolded}
          onClick={() => {
            setUnfolded((now) => !now);
          }}
        >
          {unfolded
            ? "Show less"
            : `+${formatCount(task.labels.length - CHIPS_SHOWN)} more`}
        </Button>
      )}
    </>
  );
}

export function TaskLabelList({ task }: { task: TaskLabels }) {
  const { open } = useLabelDialogActions();
  const { area, removing, renaming } = useFocusAfterRemoval(task.labels);
  const labelled = task.labels.length > 0;
  return (
    <div
      ref={area}
      role="group"
      aria-label="Labels"
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-1.5",
        !labelled && "-ml-2.5",
      )}
    >
      <Chips task={task} removing={removing} renaming={renaming} />
      {task.editable && (
        <AddLabelButton
          short={labelled}
          onAdd={() => {
            open({ kind: "task", taskId: task.taskId });
          }}
        />
      )}
    </div>
  );
}
