import { useUsedLabels } from "~/api/label.queries";
import { LabelPicker } from "~/features/labels/components/label-picker";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { type LabelAskProps, useLabelDialog } from "~/hooks/use-label-dialog";
import {
  useNewTaskLabelActions,
  useNewTaskLabels,
} from "~/hooks/use-new-task-labels";

type DraftLabelPickerProps = LabelAskProps<"draft"> & {
  onFieldFocus: () => void;
};

export function DraftLabelPicker({
  ask: { draft, typed },
  opener,
  onClose,
  onFieldFocus,
}: DraftLabelPickerProps) {
  const labels = useNewTaskLabels(draft);
  const { taken } = useLabelDialog();
  const { change } = useNewTaskLabelActions();
  const used = useUsedLabels(useShownSpace().current);
  return (
    <LabelPicker
      title="Labels of the new task"
      used={used}
      typed={typed}
      chosen={labels}
      taken={taken}
      opener={opener}
      onClose={onClose}
      onFieldFocus={onFieldFocus}
      onPick={(label, picked) => {
        change(draft, {
          set: picked ? [label] : [],
          remove: picked ? [] : [label.key],
        });
      }}
    />
  );
}
