import { useTaskLabels } from "~/api/label.queries";
import { useLabelDialogActions } from "~/hooks/use-label-dialog";

export function useAskLabel(
  taskId: string,
): ((opener: HTMLElement | null) => void) | null {
  const task = useTaskLabels(taskId);
  const { open } = useLabelDialogActions();
  return task?.editable === true
    ? (opener) => {
        open({ kind: "task", taskId }, opener);
      }
    : null;
}
