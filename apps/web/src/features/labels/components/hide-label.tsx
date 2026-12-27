import { labelText, sameLabel } from "@repo/sdk/label";

import { useHideLabel } from "~/api/label.mutations";
import { useUsedLabels } from "~/api/label.queries";
import { ConfirmDialog } from "~/components/confirm-dialog";
import { useUndoNaming } from "~/features/labels/hooks/use-undo-naming";
import { TASK } from "~/features/labels/lib/label-options";
import type { LabelAskProps } from "~/hooks/use-label-dialog";
import { formatCounted } from "~/lib/format";
import { notifyFailure, notifyWithAction } from "~/lib/notify";

export function HideLabel({
  ask: { orgId, label, onHiding },
  opener,
  onClose,
}: LabelAskProps<"hide">) {
  const used = useUsedLabels(orgId);
  const { mutateAsync } = useHideLabel(orgId);
  const undo = useUndoNaming();
  const count = used?.find((one) => sameLabel(one.label, label))?.tasks ?? 0;
  const tasks = formatCounted(count, TASK);
  const from = count === 1 ? tasks : `${tasks}, archived ones included`;
  return (
    <ConfirmDialog
      title={`Remove ${labelText(label)} everywhere?`}
      description={`It is removed from ${from}. Costs stay, under “Without ${label.key}”.`}
      confirmLabel="Remove everywhere"
      focus={{
        opener,
        moveOn: () => {
          opener?.focus();
        },
      }}
      onClose={onClose}
      onConfirm={() => {
        onHiding?.();
        mutateAsync({ orgId, label }).then(
          (hidden) => {
            notifyWithAction("LABEL.HIDDEN", {
              values: {
                from: labelText(label),
                tasks: formatCounted(hidden.tasks, TASK),
              },
              success: true,
              onAction: () => {
                undo({ orgId, undo: hidden.undo });
              },
            });
          },
          (error: unknown) => {
            notifyFailure(error, "LABEL.NOT_HIDDEN");
          },
        );
      }}
    />
  );
}
