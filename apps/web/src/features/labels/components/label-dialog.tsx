import { DraftLabelPicker } from "~/features/labels/components/draft-label-picker";
import { HideLabel } from "~/features/labels/components/hide-label";
import { RenameLabel } from "~/features/labels/components/rename-label";
import { TaskLabelPicker } from "~/features/labels/components/task-label-picker";
import type { LabelAsk } from "~/hooks/use-label-dialog";

type LabelDialogProps = {
  ask: LabelAsk;
  opener: HTMLElement | null;
  onClose: () => void;
  onFieldFocus: () => void;
};

export function LabelDialog({ ask, onFieldFocus, ...rest }: LabelDialogProps) {
  switch (ask.kind) {
    case "task":
      return (
        <TaskLabelPicker ask={ask} onFieldFocus={onFieldFocus} {...rest} />
      );
    case "draft":
      return (
        <DraftLabelPicker ask={ask} onFieldFocus={onFieldFocus} {...rest} />
      );
    case "rename":
      return <RenameLabel ask={ask} {...rest} />;
    case "hide":
      return <HideLabel ask={ask} {...rest} />;
  }
}
