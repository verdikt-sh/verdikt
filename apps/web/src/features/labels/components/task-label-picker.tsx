import { useTaskLabels, useUsedLabels } from "~/api/label.queries";
import { LabelPicker } from "~/features/labels/components/label-picker";
import { useChangeLabels } from "~/hooks/use-change-labels";
import type { LabelAskProps } from "~/hooks/use-label-dialog";

type TaskLabelPickerProps = LabelAskProps<"task"> & {
  onFieldFocus: () => void;
};

export function TaskLabelPicker({
  ask,
  opener,
  onClose,
  onFieldFocus,
}: TaskLabelPickerProps) {
  const task = useTaskLabels(ask.taskId);
  const space = task?.space ?? null;
  const used = useUsedLabels(space);
  const change = useChangeLabels(space);
  if (task?.editable !== true) {
    return null;
  }
  return (
    <LabelPicker
      title="Labels of the task"
      used={used}
      typed={ask.typed}
      chosen={task.labels}
      opener={opener}
      onClose={onClose}
      onFieldFocus={onFieldFocus}
      onPick={({ key, value }, picked) => {
        change({
          taskId: task.taskId,
          set: picked ? [{ key, value }] : [],
          remove: picked ? [] : [key],
        });
      }}
    />
  );
}
