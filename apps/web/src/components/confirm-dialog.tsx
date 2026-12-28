import { type ReactNode, type RefObject, useRef } from "react";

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
  ready?: boolean;
  cancels?: boolean;
  focus: ConfirmFocus;
  other?: { label: string; onPick: () => void } | null;
  children?: ReactNode;
  initialFocus?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onCancel?: () => void;
  onConfirm: () => void;
};

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  variant = "destructive",
  ready = true,
  cancels = true,
  focus,
  other = null,
  children,
  initialFocus,
  onClose,
  onCancel = onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const filled = children !== undefined && children !== false;
  const first = useRef<HTMLButtonElement>(null);
  const confirmed = useRef(false);
  const goOnWith = (act: () => void): void => {
    confirmed.current = true;
    onClose();
    act();
  };
  const confirm = (): void => {
    goOnWith(onConfirm);
  };
  useConfirmDialog(confirm, ready);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onCancel();
        }
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        initialFocus={initialFocus ?? first}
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
          {cancels && (
            <DialogClose asChild>
              <Button ref={first} variant="ghost" size="sm">
                Cancel
              </Button>
            </DialogClose>
          )}
          {other === null ? null : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                goOnWith(other.onPick);
              }}
            >
              {other.label}
            </Button>
          )}
          <Button
            ref={cancels ? undefined : first}
            variant={variant}
            size="sm"
            disabled={!ready}
            onClick={confirm}
          >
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
