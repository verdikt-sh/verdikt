import { ShieldQuestion } from "lucide-react";
import { type ReactNode, type RefObject, useRef, useState } from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "~/components/ui/dialog";
import { useConfirmDialog } from "~/hooks/use-confirm";

export type FocusTarget = {
  readonly current: { focus: () => void } | null;
};

type ScriptQuestionDialogProps = {
  title: ReactNode;
  description: ReactNode;
  children: ReactNode;
  safe: { label: string; onClick: () => void };
  trust: { label: string; onClick: () => void; disabled?: boolean } | null;
  other?: { label: string; onClick: () => void } | undefined;
  initialFocus?: RefObject<HTMLElement | null>;
  focusWithoutOpener?: FocusTarget | undefined;
  onClose?: (() => void) | undefined;
};

export function ScriptQuestionDialog({
  title,
  description,
  children,
  safe,
  trust,
  other,
  initialFocus,
  focusWithoutOpener,
  onClose,
}: ScriptQuestionDialogProps) {
  const safeButton = useRef<HTMLButtonElement>(null);
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  useConfirmDialog(
    trust?.onClick ?? safe.onClick,
    trust !== null && trust.disabled !== true,
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) (onClose ?? safe.onClick)();
      }}
    >
      <DialogContent
        size="script"
        showCloseButton={false}
        returnFocusTo={opener}
        onCloseAutoFocus={(event) => {
          if (opener?.isConnected !== true && focusWithoutOpener?.current) {
            event.preventDefault();
            focusWithoutOpener.current.focus();
          }
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (initialFocus?.current ?? safeButton.current)?.focus();
        }}
      >
        <div className="flex shrink-0 gap-3 px-5 py-4">
          <Card
            aria-hidden="true"
            size="list"
            tone="code"
            className="mt-0.5 size-8 shrink-0 items-center justify-center"
          >
            <ShieldQuestion className="size-4 text-muted-foreground" />
          </Card>
          <div className="min-w-0">
            <DialogTitle size="script">{title}</DialogTitle>
            <DialogDescription size="script">{description}</DialogDescription>
          </div>
        </div>
        {children}
        <div className="mt-4 flex shrink-0 items-center justify-end gap-2 border-t px-5 py-3">
          <Button
            ref={safeButton}
            variant="ghost"
            size="sm"
            onClick={safe.onClick}
          >
            {safe.label}
          </Button>
          {other === undefined ? null : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                safeButton.current?.focus();
                other.onClick();
              }}
            >
              {other.label}
            </Button>
          )}
          {trust === null ? null : (
            <Button size="sm" disabled={trust.disabled} onClick={trust.onClick}>
              {trust.label}
              <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
