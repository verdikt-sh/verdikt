import { type ReactNode, useRef } from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { useConfirmDialog } from "~/hooks/use-confirm";

export type ConfirmFocus = {
  opener: HTMLElement | null;
  moveOn: () => void;
};

type ConfirmVariant = "default" | "destructive";

const HINT_TONES = {
  default: "on-primary",
  destructive: "on-destructive",
} as const;

type ConfirmDialogProps = {
  title: string;
  description: string;
  confirmLabel: string;
  variant?: ConfirmVariant;
  focus: ConfirmFocus;
  children?: ReactNode;
  onClose: () => void;
  onConfirm: () => void;
};

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  variant = "destructive",
  focus,
  children,
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const filled = children !== undefined && children !== false;
  const cancel = useRef<HTMLButtonElement>(null);
  const confirmed = useRef(false);
  const confirm = (): void => {
    confirmed.current = true;
    onClose();
    onConfirm();
  };
  useConfirmDialog(confirm, true);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        initialFocus={cancel}
        returnFocusTo={focus.opener}
        className="sm:max-w-120"
        onCloseAutoFocus={(event) => {
          if (confirmed.current) {
            event.preventDefault();
            focus.moveOn();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle scale="dialog">{title}</DialogTitle>
          <DialogDescription scale="dialog">{description}</DialogDescription>
        </DialogHeader>
        {filled && <DialogBody>{children}</DialogBody>}
        <DialogFooter className={filled ? undefined : "mt-0"}>
          <DialogClose asChild>
            <Button ref={cancel} variant="ghost" size="sm">
              Cancel
            </Button>
          </DialogClose>
          <Button variant={variant} size="sm" onClick={confirm}>
            {confirmLabel}
            <ShortcutHint
              id="confirm"
              tone={HINT_TONES[variant]}
              className="ml-0.5"
            />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
