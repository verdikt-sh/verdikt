import { Check, CloudUpload, Link2Off } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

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

type DisconnectDialogProps = {
  organisation: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

const ICON = "mt-0.5 size-3.5 shrink-0";

const POINTS: { icon: ReactNode; text: string }[] = [
  {
    icon: <Check aria-hidden="true" className={`${ICON} text-success`} />,
    text: "Your tasks, documents and comments stay on this device, and you keep working.",
  },
  {
    icon: (
      <Link2Off
        aria-hidden="true"
        className={`${ICON} text-muted-foreground`}
      />
    ),
    text: "Board and Copy link are hidden until you connect again.",
  },
  {
    icon: (
      <CloudUpload
        aria-hidden="true"
        className={`${ICON} text-muted-foreground`}
      />
    ),
    text: "Nothing new goes to the server. What is already there stays visible to the organization.",
  },
];

export function DisconnectDialog({
  organisation,
  busy,
  onCancel,
  onConfirm,
}: DisconnectDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  useConfirmDialog(onConfirm, !busy);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onCancel();
        }
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        initialFocus={cancel}
        returnFocusTo={opener}
        className="sm:max-w-120"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">
            Disconnect from {organisation}?
          </DialogTitle>
          <DialogDescription scale="dialog">
            Your tasks in {organisation} come back to Personal. Tasks and
            documents of other members are removed from this device.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ul className="flex flex-col gap-2 text-body">
            {POINTS.map(({ icon, text }) => (
              <li key={text} className="flex items-start gap-2.5">
                {icon}
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button ref={cancel} variant="ghost" size="sm" disabled={busy}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            size="sm"
            disabled={busy}
            onClick={onConfirm}
          >
            Disconnect
            <ShortcutHint
              id="confirm"
              tone="on-destructive"
              className="ml-0.5"
            />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
