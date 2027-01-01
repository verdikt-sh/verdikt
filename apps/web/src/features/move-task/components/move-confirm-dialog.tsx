import type { SendKind } from "@repo/sdk";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { type DialogPoint, DialogPoints } from "~/components/dialog-points";

type MoveConfirmDialogProps = {
  organisation: string;
  copiesConversations: boolean | null;
  sent: ReadonlySet<SendKind> | null;
  accountPoints?: readonly DialogPoint[];
  opener: HTMLElement | null;
  onClose: () => void;
  onConfirm: () => void;
};

type Sent = Pick<MoveConfirmDialogProps, "copiesConversations" | "sent">;

function teamSentence(sent: Sent["sent"]): string {
  return sent === null || sent.has("documents")
    ? "Your team will see the task, its documents and its comments."
    : "Your team will see the task and its comments, with the passages they quote. Its documents are not sent.";
}

function conversationsSentence({ copiesConversations, sent }: Sent): string {
  if (copiesConversations === false) {
    return "";
  }
  if (sent === null) {
    return "If the server keeps conversations, the task's are copied to it, and no other member sees them.";
  }
  if (!sent.has("conversations")) {
    return "Its conversations are not sent.";
  }
  return sent.has("side")
    ? "Its conversations are copied to the server with the rest of them, such as subagents and large results, which can hold code. No other member sees them."
    : "Its conversations are copied to the server, and no other member sees them.";
}

export function MoveConfirmDialog({
  organisation,
  copiesConversations,
  sent,
  accountPoints = [],
  opener,
  onClose,
  onConfirm,
}: MoveConfirmDialogProps) {
  return (
    <ConfirmDialog
      title={`Move to ${organisation}?`}
      description={[
        `The task moves to the ${organisation} space, and you keep working on it as before.`,
        teamSentence(sent),
        conversationsSentence({ copiesConversations, sent }),
        sent?.has("costs") === true ? "Its costs are sent too." : "",
      ]
        .filter((sentence) => sentence !== "")
        .join(" ")}
      confirmLabel="Move"
      variant="default"
      focus={{ opener, moveOn: () => opener?.focus() }}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      {accountPoints.length > 0 && <DialogPoints points={accountPoints} />}
    </ConfirmDialog>
  );
}
