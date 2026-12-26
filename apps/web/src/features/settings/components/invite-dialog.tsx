import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { Copy } from "lucide-react";
import { useRef } from "react";

import { useCreateInvitationLink } from "~/api/server.mutations";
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
import { LinkBox } from "~/features/settings/components/link-box";
import { useIssuedLink } from "~/features/settings/hooks/use-issued-link";
import { useConfirmDialog } from "~/hooks/use-confirm";
import { type MessageValues, messageOf } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

type InviteDialogProps = {
  orgId: string;
  values: MessageValues & { organisation: string };
  opener: HTMLElement | null;
  onClose: () => void;
  onCopied: () => void;
  onRefused: (error: unknown) => void;
};

export function InviteDialog({
  orgId,
  values,
  opener,
  onClose,
  onCopied,
  onRefused,
}: InviteDialogProps) {
  const create = useCreateInvitationLink();
  const cancel = useRef<HTMLButtonElement>(null);
  const { keep, release } = useIssuedLink({
    orgId,
    issue: () => create.mutateAsync(orgId),
    onRefused,
  });
  const link = create.data ?? null;
  const copy = (): void => {
    if (link === null) {
      return;
    }
    keep();
    navigator.clipboard.writeText(link.url).then(onCopied, () => {
      release();
      notifyFailure(null, "ACCESS_LINK.NOT_COPIED");
    });
  };
  useConfirmDialog(copy, link !== null);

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
        initialFocus={cancel}
        returnFocusTo={opener}
        className="sm:max-w-120"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">
            Invite to {values.organisation}
          </DialogTitle>
          <DialogDescription scale="dialog">
            Send this link yourself. It works once, for 7 days, and the person
            joins as a member. It is not shown again.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <LinkBox
            url={link?.url ?? null}
            error={
              create.isError
                ? messageOf(
                    exceptionCodeOf(create.error) ?? "UNEXPECTED",
                    values,
                  ).text
                : null
            }
          />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button ref={cancel} variant="ghost" size="sm">
              Cancel
            </Button>
          </DialogClose>
          <Button size="sm" disabled={link === null} onClick={copy}>
            <Copy aria-hidden="true" />
            Copy link
            <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
