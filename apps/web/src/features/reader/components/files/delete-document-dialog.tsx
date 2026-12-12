import { ConfirmDialog } from "~/components/confirm-dialog";
import type { PendingDeletion } from "~/features/reader/hooks/use-document-deletion";
import { fileName } from "~/features/reader/lib/file-path";

type DeleteDocumentDialogProps = {
  pending: PendingDeletion;
  onClose: () => void;
  onConfirm: (path: string) => void;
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

export function DeleteDocumentDialog({
  pending,
  onClose,
  onConfirm,
}: DeleteDocumentDialogProps) {
  return (
    <ConfirmDialog
      title={`Delete ${fileName(pending.path)}?`}
      description="It is deleted from the task's folder. This can't be undone."
      confirmLabel="Delete"
      focus={{ opener: pending.opener, moveOn: focusPanel }}
      onClose={onClose}
      onConfirm={() => {
        onConfirm(pending.path);
      }}
    />
  );
}
