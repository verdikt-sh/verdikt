import { Check, CloudOff, CloudUpload, Link2Off } from "lucide-react";
import { useRef, useState } from "react";

import { type DialogPoint, DialogPoints } from "~/components/dialog-points";
import { OnlyOnServerNote } from "~/components/only-on-server-note";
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
import type { OnlyOnServer } from "~/lib/only-on-server";
import { formatUnsentReturns } from "~/lib/unsent-item";

type DisconnectDialogProps = {
  organisation: string;
  notSent?: number;
  onlyOnServer?: OnlyOnServer | null;
  isReachable?: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

const POINTS: readonly DialogPoint[] = [
  {
    icon: Check,
    tone: "success",
    text: "Your tasks, documents and comments stay on this device, and you keep working.",
  },
  {
    icon: Link2Off,
    text: "Board and Copy link are hidden until you connect again.",
  },
  {
    icon: CloudUpload,
    text: "Nothing new goes to the server. What is already there stays visible to the organization.",
  },
];

function notSentPoint(count: number): DialogPoint {
  return {
    icon: CloudOff,
    tone: "warning",
    text: formatUnsentReturns(count),
  };
}

export function DisconnectDialog({
  organisation,
  notSent = 0,
  onlyOnServer = null,
  isReachable = true,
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
  const waits = busy || onlyOnServer?.isComingBack === true;
  useConfirmDialog(onConfirm, !waits);
  const points = notSent > 0 ? [notSentPoint(notSent), ...POINTS] : POINTS;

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
          {onlyOnServer === null ? null : (
            <OnlyOnServerNote
              organisation={organisation}
              only={onlyOnServer}
              isReachable={isReachable}
              otherwise="If you disconnect now, it all stays there, and connecting again does not bring it back."
            />
          )}
          <DialogPoints points={points} />
        </DialogBody>
        <DialogFooter className="flex-wrap">
          <DialogClose asChild>
            <Button ref={cancel} variant="ghost" size="sm" disabled={busy}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            size="sm"
            disabled={waits}
            onClick={onConfirm}
          >
            {onlyOnServer === null ? "Disconnect" : "Leave them and disconnect"}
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
