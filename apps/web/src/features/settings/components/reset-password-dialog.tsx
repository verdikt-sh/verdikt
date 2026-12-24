import type { Member } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { Copy } from "lucide-react";
import { useRef } from "react";

import {
  useCreateResetLink,
  useResetMemberPassword,
} from "~/api/server.mutations";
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
import { theirDevicesAre } from "~/lib/device-count";
import { type MessageValues, messageOf } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

type ResetPasswordDialogProps = {
  orgId: string;
  member: Member;
  values: MessageValues;
  opener: HTMLElement | null;
  onClose: () => void;
  onCopied: () => void;
  onRefused: (error: unknown) => void;
  onFailed: (error: unknown) => void;
};

function signedOutOf({ deviceCount }: Member): string {
  return deviceCount === 0
    ? "Their password stops working."
    : `Their password stops working and ${theirDevicesAre(deviceCount)} signed out at once.`;
}

export function ResetPasswordDialog({
  orgId,
  member,
  values,
  opener,
  onClose,
  onCopied,
  onRefused,
  onFailed,
}: ResetPasswordDialogProps) {
  const create = useCreateResetLink();
  const cancel = useRef<HTMLButtonElement>(null);
  const reset = useResetMemberPassword();
  const { keep, release } = useIssuedLink({
    orgId,
    issue: () => create.mutateAsync({ orgId, memberId: member.id }),
    onRefused,
  });
  const link = create.data ?? null;
  const ready = link !== null && !reset.isPending;
  const confirm = (): void => {
    if (link === null || reset.isPending) {
      return;
    }
    keep();
    reset.mutateAsync({ orgId, memberId: member.id }).then(
      () =>
        navigator.clipboard.writeText(link.url).then(onCopied, () => {
          notifyFailure(null, "ACCESS_LINK.NOT_COPIED");
        }),
      (error: unknown) => {
        release();
        onFailed(error);
      },
    );
  };
  useConfirmDialog(confirm, ready);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !reset.isPending) {
          onClose();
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
            Reset {member.name}'s password?
          </DialogTitle>
          <DialogDescription scale="dialog">
            {signedOutOf(member)} You get a link to send them: it opens Verdikt
            on a new password.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <LinkBox
            url={link?.url ?? null}
            error={
              create.isError
                ? messageOf(exceptionCodeOf(create.error) ?? "UNEXPECTED", {
                    ...values,
                    name: member.name,
                  }).text
                : null
            }
          />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button
              ref={cancel}
              variant="ghost"
              size="sm"
              disabled={reset.isPending}
            >
              Cancel
            </Button>
          </DialogClose>
          <Button size="sm" disabled={!ready} onClick={confirm}>
            <Copy aria-hidden="true" />
            Reset and copy link
            <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
