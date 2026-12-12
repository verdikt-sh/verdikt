import type { ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "~/components/ui/dialog";

type ReviewDialogProps = {
  open: boolean;
  sending: boolean;
  onClose: () => void;
  onReturnFocus: () => void;
  children: ReactNode;
};

export function ReviewDialog({
  open,
  sending,
  onClose,
  onReturnFocus,
  children,
}: ReviewDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        size="script"
        showCloseButton={!sending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (open) onReturnFocus();
        }}
      >
        <div className="flex shrink-0 flex-wrap items-start justify-between gap-x-4 gap-y-2 py-4 pr-12 pl-5">
          <div className="min-w-0">
            <DialogTitle size="script">Review the issue</DialogTitle>
            <DialogDescription size="script">
              This is exactly what will be posted. Edit anything.
            </DialogDescription>
          </div>
          <ol
            aria-label="Steps"
            className="flex items-center gap-2 pt-1 text-detail-muted"
          >
            <li>1 Describe</li>
            <li aria-hidden="true" className="w-4 border-t" />
            <li aria-current="step" className="text-foreground">
              2 Review
            </li>
          </ol>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}
