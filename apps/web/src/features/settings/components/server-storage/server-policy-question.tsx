import { isSingularKind } from "@repo/sdk/storage-alert-words";

import { ConfirmDialog } from "~/components/confirm-dialog";
import type { ServerPolicyQuestion } from "~/features/settings/hooks/use-server-policy-change";
import { formatLongDay } from "~/lib/date-format";
import { formatStoredBytes } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { kindName } from "~/lib/stored-kinds";

function heldText({ change, heldBytes }: ServerPolicyQuestion): string | null {
  if (heldBytes === null || heldBytes === 0) {
    return null;
  }
  const why =
    change.kind === "conversations"
      ? "conversations their authors moved"
      : "documents their authors moved";
  return `About ${formatStoredBytes(heldBytes)} of it exists only on the server: ${why}.`;
}

function delayText({ change, effectiveAt }: ServerPolicyQuestion): string {
  if (effectiveAt === null) {
    return "This server deletes it at once, and it cannot be undone.";
  }
  const told =
    change.kind === "conversations"
      ? "members are told, and can bring back their own conversations until then"
      : "members are told, and you can undo it until then";
  return `Nothing is deleted before ${formatLongDay(Date.parse(effectiveAt))}: ${told}.`;
}

export function ServerPolicyQuestionDialog({
  question,
}: {
  question: ServerPolicyQuestion;
}) {
  const { change, bytes, stopsKeeping, changedMeanwhile, answer } = question;
  const name = kindName(change.kind).toLowerCase();
  const verb = isSingularKind(change.kind) ? "is" : "are";
  return (
    <ConfirmDialog
      title={
        stopsKeeping
          ? `Stop keeping ${name}?`
          : `Change how ${name} ${verb} kept?`
      }
      description={[
        changedMeanwhile ? MESSAGES["STORAGE.CHANGED_MEANWHILE"].text : null,
        `This deletes about ${formatStoredBytes(bytes)}, for every member.`,
        heldText(question),
        delayText(question),
      ]
        .filter((sentence) => sentence !== null)
        .join(" ")}
      confirmLabel="Delete and apply"
      focus={{
        opener: change.opener,
        moveOn: () => change.opener?.focus(),
      }}
      onClose={() => undefined}
      onCancel={() => {
        answer(false);
      }}
      onConfirm={() => {
        answer(true);
      }}
    />
  );
}
