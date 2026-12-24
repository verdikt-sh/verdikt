import { ClipboardPaste } from "lucide-react";
import { Fragment, useRef } from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  isControl,
  type PastePart,
} from "~/features/terminal/lib/paste-safety";
import { useConfirmDialog } from "~/hooks/use-confirm";

type PasteConfirmDialogProps = {
  shown: readonly PastePart[] | undefined;
  onSettle: (confirmed: boolean) => void;
  onClosed: () => void;
};

export function PasteConfirmDialog({
  shown,
  onSettle,
  onClosed,
}: PasteConfirmDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const open = shown !== undefined;
  useConfirmDialog(() => {
    onSettle(true);
  }, open);
  const parts = shown ?? [];
  const hidden = parts.filter(isControl).length;
  return (
    <Dialog
      open={open}
      onOpenChange={(opened) => {
        if (!opened) {
          onSettle(false);
        }
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        initialFocus={cancel}
        className="sm:max-w-130"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <div className="flex gap-3 px-5 py-4">
          <Card
            aria-hidden="true"
            size="list"
            tone="warning"
            className="mt-0.5 size-8 shrink-0 items-center justify-center"
          >
            <ClipboardPaste className="size-4 text-warning" />
          </Card>
          <div className="min-w-0">
            <DialogTitle scale="dialog">
              Paste text with control characters?
            </DialogTitle>
            <DialogDescription scale="dialog">
              The clipboard holds {hidden}{" "}
              {hidden === 1 ? "character" : "characters"} you cannot see. In a
              terminal they can end the paste and run what follows. The program
              running here does not guard against it.
            </DialogDescription>
          </div>
        </div>
        <DialogBody>
          <p className="mb-1.5 text-detail-muted">What will be pasted</p>
          <Card tone="code" size="list">
            <pre
              aria-label="Clipboard text"
              className="max-h-40 overflow-y-auto px-3 py-2.5 font-mono text-command wrap-break-word whitespace-pre-wrap"
            >
              {parts.map((part, index) =>
                isControl(part) ? (
                  <Fragment key={index}>
                    <Badge variant="caution" className="mx-0.5">
                      {part.control}
                    </Badge>
                    {part.breaks ? "\n" : null}
                  </Fragment>
                ) : (
                  <Fragment key={index}>{part.text}</Fragment>
                ),
              )}
            </pre>
          </Card>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button ref={cancel} variant="ghost" size="sm">
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onSettle(true);
            }}
          >
            Paste anyway
            <ShortcutHint id="confirm" className="ml-0.5" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
