import { ConfirmDialog } from "~/components/confirm-dialog";
import type { PendingDeletion } from "~/features/reader/hooks/use-document-deletion";
import { formatCount } from "~/lib/count";

type DeleteDocumentDialogProps = {
  pending: PendingDeletion;
  onClose: () => void;
  onConfirm: (version: PendingDeletion) => void;
};

const LANDINGS =
  '[role="document"], [data-slot="drawn-document"], [role="combobox"][aria-label="Search files"]';

function isShown(element: HTMLElement): boolean {
  return element.closest('[style*="display: none"]') === null;
}

function focusPanel(): void {
  requestAnimationFrame(() => {
    const shown = [...document.querySelectorAll<HTMLElement>(LANDINGS)].find(
      isShown,
    );
    shown?.focus({ preventScroll: true });
  });
}

function whatGoes({ label, others }: PendingDeletion): string {
  if (others === 0) {
    return "It is deleted from the task's folder. This can't be undone.";
  }
  const left =
    others === 1
      ? "The other version stays."
      : `The other ${formatCount(others)} versions stay.`;
  return `Only the version ${label} is deleted. ${left} This can't be undone.`;
}

export function DeleteDocumentDialog({
  pending,
  onClose,
  onConfirm,
}: DeleteDocumentDialogProps) {
  return (
    <ConfirmDialog
      title={`Delete ${pending.name}?`}
      description={whatGoes(pending)}
      confirmLabel="Delete"
      focus={{ opener: pending.opener, moveOn: focusPanel }}
      onClose={onClose}
      onConfirm={() => {
        onConfirm(pending);
      }}
    />
  );
}
