import type { Label } from "@repo/sdk/label";
import { useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { LabelChip } from "~/components/label-chip";
import type { LabelChange } from "~/lib/flow-in-task";

type OwnTaskDialogProps = {
  token: string;
  others: readonly LabelChange[];
  onClose: () => void;
  onConfirm: () => void;
};

function Chips({ labels }: { labels: readonly Label[] }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {labels.map((label) => (
        <LabelChip key={label.key} label={label} readOnly />
      ))}
    </span>
  );
}

export function OwnTaskDialog({
  token,
  others,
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
      description="A task has one value for a label, and this flow always sets another one."
      confirmLabel="Start in a new task"
      variant="default"
      focus={{ opener, moveOn: () => opener?.focus() }}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-body">
        <span>This task has</span>
        <Chips labels={others.map(({ from }) => from)} />
        <span>This flow sets</span>
        <Chips labels={others.map(({ to }) => to)} />
      </div>
    </ConfirmDialog>
  );
}
