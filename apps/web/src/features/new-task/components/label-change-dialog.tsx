import { ArrowRight } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { LabelChip } from "~/components/label-chip";
import type { LabelChange } from "~/lib/flow-in-task";

const NAMES = new Intl.ListFormat("en");

type LabelChangeDialogProps = {
  changes: readonly LabelChange[];
  onClose: () => void;
  onConfirm: () => void;
};

export function LabelChangeDialog({
  changes,
  onClose,
  onConfirm,
}: LabelChangeDialogProps) {
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const keys = NAMES.format(changes.map(({ to }) => to.key));
  return (
    <ConfirmDialog
      title={`Change ${keys} on this task?`}
      description="The change is for the whole task, including the costs it already has."
      confirmLabel="Change and launch"
      variant="default"
      focus={{ opener, moveOn: () => opener?.focus() }}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <ul className="flex flex-col gap-2">
        {changes.map(({ from, to }) => (
          <li key={to.key} className="flex min-w-0 items-center gap-2">
            <LabelChip label={from} readOnly />
            <ArrowRight
              role="img"
              aria-label="becomes"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <LabelChip label={to} readOnly />
          </li>
        ))}
      </ul>
    </ConfirmDialog>
  );
}
