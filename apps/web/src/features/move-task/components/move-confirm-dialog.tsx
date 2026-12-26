import { ConfirmDialog } from "~/components/confirm-dialog";

type MoveConfirmDialogProps = {
  organisation: string;
  copiesConversations: boolean | null;
  opener: HTMLElement | null;
  onClose: () => void;
  onConfirm: () => void;
};

function conversationsSentence(copiesConversations: boolean | null): string {
  if (copiesConversations === null) {
    return " If the server keeps conversations, the task's are copied to it, and no other member sees them.";
  }
  return copiesConversations
    ? " Its conversations are copied to the server, and no other member sees them."
    : "";
}

export function MoveConfirmDialog({
  organisation,
  copiesConversations,
  opener,
  onClose,
  onConfirm,
}: MoveConfirmDialogProps) {
  return (
    <ConfirmDialog
      title={`Move to ${organisation}?`}
      description={`The task moves to the ${organisation} space, and you keep working on it as before. Your team will see the task, its documents and its comments.${conversationsSentence(copiesConversations)}`}
      confirmLabel="Move"
      variant="default"
      focus={{ opener, moveOn: () => opener?.focus() }}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
