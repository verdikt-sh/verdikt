import type { LabelNow, UsedLabel } from "@repo/sdk";
import {
  type Label,
  LABEL_REFUSALS,
  type LabelRead,
  labelText,
  readLabelParts,
  sameLabel,
} from "@repo/sdk/label";
import { useId, useRef, useState } from "react";

import { useRenameLabel } from "~/api/label.mutations";
import { useRenamedLabels, useUsedLabels } from "~/api/label.queries";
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { useUndoNaming } from "~/features/labels/hooks/use-undo-naming";
import { TASK } from "~/features/labels/lib/label-options";
import type { LabelAskProps } from "~/hooks/use-label-dialog";
import { formatCounted } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure, notifyWithAction } from "~/lib/notify";

const NONE_USED: readonly UsedLabel[] = [];

const NONE_RENAMED: readonly LabelNow[] = [];

function readAs({ key, value }: Label, text: string): LabelRead {
  return value === null
    ? readLabelParts({ key: text, value: null })
    : readLabelParts({ key, value: text });
}

function targetOf(label: Label, read: LabelRead): Label | null {
  return read.kind === "label" && labelText(read.label) !== labelText(label)
    ? read.label
    : null;
}

function namedNow(
  label: Label,
  { typed, renamed }: { typed: Label; renamed: readonly LabelNow[] },
): Label {
  const now = renamed.find((one) => sameLabel(one.label, typed))?.now ?? typed;
  return sameLabel(now, label) ? typed : now;
}

function mergedInto(
  label: Label,
  { now, used }: { now: Label | null; used: readonly UsedLabel[] },
): UsedLabel | null {
  return now === null || sameLabel(label, now)
    ? null
    : (used.find((one) => sameLabel(one.label, now)) ?? null);
}

function noteOf({
  to,
  now,
  merged,
}: {
  to: Label | null;
  now: Label | null;
  merged: UsedLabel | null;
}): string {
  if (merged !== null) {
    return `Merges with ${labelText(merged.label)}. ${formatCounted(merged.tasks, TASK)}.`;
  }
  return to === null || now === null || sameLabel(to, now)
    ? "Flow files are not changed."
    : `Becomes ${labelText(now)}. Flow files are not changed.`;
}

function errorOf(
  read: LabelRead,
  {
    text,
    now,
    used,
  }: { text: string; now: Label | null; used: readonly UsedLabel[] },
): string | null {
  if (read.kind === "refused") {
    return text === "" ? null : LABEL_REFUSALS[read.reason];
  }
  const { key, value } = now ?? read.label;
  return value === null &&
    used.some(({ label }) => label.key === key && label.value !== null)
    ? MESSAGES["LABEL.KEY_TAKEN"].text
    : null;
}

export function RenameLabel({
  ask: { orgId, label, onRenamed },
  opener,
  onClose,
}: LabelAskProps<"rename">) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const sent = useRef(false);
  const used = useUsedLabels(orgId) ?? NONE_USED;
  const renamed = useRenamedLabels(orgId) ?? NONE_RENAMED;
  const { mutateAsync, isPending } = useRenameLabel();
  const undo = useUndoNaming();
  const [text, setText] = useState(label.value ?? label.key);
  const read = readAs(label, text);
  const now =
    read.kind === "label"
      ? namedNow(label, { typed: read.label, renamed })
      : null;
  const error = errorOf(read, { text, now, used });
  const to = error === null ? targetOf(label, read) : null;
  const merged = to === null ? null : mergedInto(label, { now, used });
  const tasks = used.find((one) => sameLabel(one.label, label))?.tasks ?? 0;

  const submit = (): void => {
    if (to === null || sent.current) {
      return;
    }
    sent.current = true;
    mutateAsync(
      { orgId, from: label, to },
      {
        onSuccess: (done) => {
          onClose();
          onRenamed?.(done.to);
        },
      },
    ).then(
      (done) => {
        notifyWithAction(done.merged ? "LABEL.MERGED" : "LABEL.RENAMED", {
          values: {
            from: labelText(label),
            to: labelText(done.to),
            tasks: formatCounted(done.tasks, TASK),
          },
          success: true,
          onAction: () => {
            undo({ orgId, undo: done.undo });
          },
        });
      },
      (failure: unknown) => {
        sent.current = false;
        notifyFailure(failure, "LABEL.NOT_RENAMED");
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isPending) {
          onClose();
        }
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        initialFocus={field}
        returnFocusTo={opener}
        className="sm:max-w-105"
      >
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle scale="dialog">Rename {labelText(label)}</DialogTitle>
            <DialogDescription scale="dialog">
              {tasks === 1
                ? "Changes 1 task and its costs."
                : `Changes ${formatCounted(tasks, TASK)}, archived ones included, and their costs.`}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field className="wrap-anywhere">
              <FieldLabel htmlFor={id}>
                {label.value === null ? "Label" : label.key}
              </FieldLabel>
              <Input
                ref={field}
                id={id}
                value={text}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={error !== null}
                aria-describedby={`${id}-note`}
                onFocus={(event) => {
                  event.target.select();
                }}
                onChange={(event) => {
                  setText(event.target.value);
                }}
              />
              {error === null ? (
                <FieldDescription id={`${id}-note`} scale="note">
                  {noteOf({ to, now, merged })}
                </FieldDescription>
              ) : (
                <FieldError id={`${id}-note`}>{error}</FieldError>
              )}
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" size="sm">
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="submit"
              size="sm"
              disabled={to === null}
              aria-disabled={isPending ? true : undefined}
            >
              {merged === null ? "Rename" : "Merge"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
