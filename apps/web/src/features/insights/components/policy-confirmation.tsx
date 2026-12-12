import { isSingularKind } from "@repo/sdk/storage-alert-words";

import { ConfirmDialog } from "~/components/confirm-dialog";
import type { PolicyQuestion } from "~/features/insights/hooks/use-policy-change";
import { ageLabel } from "~/features/insights/lib/policy-choices";
import { kindName } from "~/features/insights/lib/stored-kinds";
import { formatStoredBytes } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

type PolicyConfirmationProps = {
  question: PolicyQuestion;
  onCancel: () => void;
  onConfirm: () => void;
};

type Wording = { title: string; leaving: string };

function wordingOf({ kind, edit }: PolicyQuestion["change"]): Wording {
  const name = kindName(kind).toLowerCase();
  if (edit.field === "keep" && !edit.value) {
    return { title: `Stop keeping ${name}?`, leaving: `all the ${name}` };
  }
  if (edit.field === "maxAgeDays" && edit.value !== null) {
    const age = ageLabel(edit.value);
    return {
      title: `Keep ${name} for ${age}?`,
      leaving: `the ${name} older than ${age}`,
    };
  }
  if (edit.field === "maxBytes" && edit.value !== null) {
    return {
      title: `Keep up to ${formatStoredBytes(edit.value)} of ${name}?`,
      leaving: `the oldest ${name}`,
    };
  }
  return {
    title: `Change how ${name} ${isSingularKind(kind) ? "is" : "are"} kept?`,
    leaving: `the ${name} past the other limits`,
  };
}

export function PolicyConfirmation({
  question,
  onCancel,
  onConfirm,
}: PolicyConfirmationProps) {
  const { change, bytes, changedMeanwhile } = question;
  const { title, leaving } = wordingOf(change);
  const deletes = `This deletes ${leaving}: about ${formatStoredBytes(bytes)}, for every member.`;
  return (
    <ConfirmDialog
      title={title}
      description={
        changedMeanwhile
          ? `${MESSAGES["STORAGE.CHANGED_MEANWHILE"].text} ${deletes}`
          : deletes
      }
      confirmLabel="Delete and apply"
      focus={{
        opener: change.opener,
        moveOn: () => change.opener?.focus(),
      }}
      onClose={onCancel}
      onConfirm={onConfirm}
    />
  );
}
