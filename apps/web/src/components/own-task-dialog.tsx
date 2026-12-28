import { useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { LabelChips } from "~/components/label-chips";
import type { LabelChange } from "~/lib/flow-in-task";

type OwnTaskDialogProps = {
  token: string;
  others: readonly LabelChange[];
  note?: string | null;
  onClose: () => void;
  onConfirm: () => void;
};

export function OwnTaskDialog({
  token,
  others,
  note = null,
  onClose,
  onConfirm,
}: OwnTaskDialogProps) {
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  return (
    <ConfirmDialog
      title={`${token} needs a task of its own`}
      description="A task has one value for a label, and this flow sets another one."
      confirmLabel="Start in a new task"
      variant="default"
      focus={{ opener, moveOn: () => opener?.focus() }}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-body">
          <span>This task has</span>
          <LabelChips labels={others.map(({ from }) => from)} />
          <span>This flow sets</span>
          <LabelChips labels={others.map(({ to }) => to)} />
        </div>
        {note === null ? null : <p className="text-note-muted">{note}</p>}
      </div>
    </ConfirmDialog>
  );
}
