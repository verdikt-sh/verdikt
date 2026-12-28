import { LabelChangeDialog } from "~/features/new-task/components/label-change-dialog";
import { OwnTaskDialog } from "~/features/new-task/components/own-task-dialog";
import type { useFlowInTask } from "~/features/new-task/hooks/use-flow-in-task";

type LabelQuestionProps = {
  open: boolean;
  start: Pick<
    ReturnType<typeof useFlowInTask>,
    "asking" | "flow" | "changes" | "others"
  >;
  onClose: () => void;
  onChange: () => void;
  onNewTask: () => void;
};

export function LabelQuestion({
  open,
  start: { asking, flow, changes, others },
  onClose,
  onChange,
  onNewTask,
}: LabelQuestionProps) {
  if (!open || flow === null) {
    return null;
  }
  if (asking === "own-task") {
    return (
      <OwnTaskDialog
        token={flow.token}
        others={others}
        onClose={onClose}
        onConfirm={onNewTask}
      />
    );
  }
  return asking === "asks" ? (
    <LabelChangeDialog
      changes={changes}
      onClose={onClose}
      onConfirm={onChange}
    />
  ) : null;
}
