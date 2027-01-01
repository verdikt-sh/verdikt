import type {
  DeviceKind,
  FreeUpGroup,
  FreeUpGroups,
  KeepRulePreview,
  MoveStatuses,
  StoredItem,
} from "@repo/sdk";
import { type ReactNode, useId, useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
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
import { Label } from "~/components/ui/label";
import { useMoveStatuses } from "~/features/settings/api/device-storage.queries";
import { ListState } from "~/features/settings/components/list-state";
import { SettingLine } from "~/features/settings/components/setting-line";
import {
  bytesOf,
  ITEMS,
  moveReasonText,
  removedFacts,
} from "~/features/settings/lib/stored-item-words";
import type { WiderPin } from "~/features/settings/lib/stored-pins";
import { formatLongDay } from "~/lib/date-format";
import { formatCount, formatCounted, formatStoredBytes } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

const NAMED_AT_MOST = 5;

type AskedDialogProps = {
  opener: HTMLElement | null;
  onClose: () => void;
  onConfirm: () => void;
};

type MoveStatus = MoveStatuses["moves"][number];

const GROUP_TEXTS: Record<FreeUpGroup, { name: string; detail: string }> = {
  "custom-rules": {
    name: "What your rules remove",
    detail:
      "Now, whatever the days. Never in a task that is on. What cannot be made again is gone for good.",
  },
  backups: {
    name: "Older database backups",
    detail: "The latest one stays. The others are gone for good.",
  },
  caches: {
    name: "Caches",
    detail: "The next start is a little slower.",
  },
  "member-documents": {
    name: "Teammates' documents not opened for 3 days",
    detail: "Downloaded again when you open them.",
  },
};

export function focusOf(opener: HTMLElement | null) {
  return {
    opener,
    moveOn: () => {
      opener?.focus();
    },
  };
}

export function DialogLines({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-border/60">{children}</div>;
}

export function DialogSize({ bytes }: { bytes: number }) {
  return (
    <span className="text-item tabular-nums">{formatStoredBytes(bytes)}</span>
  );
}

function RemovedFacts({ items }: { items: readonly StoredItem[] }) {
  return (
    <DialogLines>
      {removedFacts(items).map(({ title, detail, bytes }) => (
        <SettingLine key={title} title={title} detail={detail}>
          <DialogSize bytes={bytes} />
        </SettingLine>
      ))}
    </DialogLines>
  );
}

export function RemoveItemsDialog({
  items,
  opener,
  onRemoved,
  onClose,
  onConfirm,
}: AskedDialogProps & {
  items: readonly StoredItem[];
  onRemoved: () => void;
}) {
  return (
    <ConfirmDialog
      title={`Remove ${formatCounted(items.length, ITEMS)} from ${THIS_DEVICE.device}?`}
      description="Removed at once, with no undo. Teammates and the server keep their copies."
      confirmLabel={`Remove ${formatStoredBytes(bytesOf(items))}`}
      focus={{ opener, moveOn: onRemoved }}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <RemovedFacts items={items} />
    </ConfirmDialog>
  );
}

export function StopKeepingDialog({
  wider,
  opener,
  onClose,
  onConfirm,
}: AskedDialogProps & { wider: readonly WiderPin[] }) {
  const [only] = wider;
  return (
    <ConfirmDialog
      title="Stop always keeping?"
      description={
        wider.length === 1 && only !== undefined
          ? `Verdikt always keeps ${only.text}, not only what you selected. All of it follows your rules again.`
          : "Verdikt always keeps more than what you selected. All of this follows your rules again:"
      }
      confirmLabel="Stop keeping all of it"
      variant="default"
      focus={focusOf(opener)}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      {wider.length > 1 ? (
        <ul className="list-disc py-2 pl-5 text-item">
          {wider.slice(0, NAMED_AT_MOST).map(({ key, text }) => (
            <li key={key} className="py-0.5 first-letter:uppercase">
              {text}
            </li>
          ))}
          {wider.length > NAMED_AT_MOST ? (
            <li className="py-0.5">
              {formatCount(wider.length - NAMED_AT_MOST)} more
            </li>
          ) : null}
        </ul>
      ) : undefined}
    </ConfirmDialog>
  );
}

function laterText(day: string, { all }: { all: boolean }): string {
  return all
    ? `Nothing is removed before ${day}, and you can undo it until then.`
    : `What can come back leaves now. The rest is not removed before ${day}, and you can undo it until then.`;
}

export function KeepLessDialog({
  title,
  confirmLabel,
  preview: { count, bytes, waits, leavesAt, items },
  opener,
  onClose,
  onConfirm,
}: AskedDialogProps & {
  title: string;
  confirmLabel: string;
  preview: KeepRulePreview;
}) {
  const removes = `This removes ${formatCounted(count, ITEMS)}, about ${formatStoredBytes(bytes)}.`;
  const later =
    waits && leavesAt !== null
      ? ` ${laterText(formatLongDay(Date.parse(leavesAt)), { all: count === items.length && items.every((item) => item.leavesAt !== null) })}`
      : "";
  return (
    <ConfirmDialog
      title={title}
      description={`${removes}${later}`}
      confirmLabel={confirmLabel}
      focus={focusOf(opener)}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <RemovedFacts items={items} />
    </ConfirmDialog>
  );
}

export function FreeUpDialog({
  groups,
  read,
  opener,
  onClose,
  onConfirm,
}: {
  groups: FreeUpGroups["groups"];
  read: { isFetching: boolean; hasFailed: boolean; onRetry: () => void };
  opener: HTMLElement | null;
  onClose: () => void;
  onConfirm: (groups: FreeUpGroup[]) => void;
}) {
  const fieldId = useId();
  const [left, setLeft] = useState<readonly FreeUpGroup[]>([]);
  const picked = groups.filter(({ id }) => !left.includes(id));
  const bytes = bytesOf(picked);
  return (
    <ConfirmDialog
      title="Free up space"
      description="Removed at once, with no undo."
      confirmLabel={`Free up ${formatStoredBytes(bytes)}`}
      variant="default"
      ready={bytes > 0 && !read.isFetching && !read.hasFailed}
      focus={focusOf(opener)}
      onClose={onClose}
      onConfirm={() => {
        onConfirm(picked.map(({ id }) => id));
      }}
    >
      {read.hasFailed ? (
        <ListState
          text={MESSAGES["DEVICE_STORAGE.ITEMS_NOT_LOADED"].text}
          failed
          retrying={read.isFetching}
          onRetry={read.onRetry}
        />
      ) : null}
      {groups.length === 0 && !read.hasFailed ? (
        <p role="status" className="py-3 text-note-muted">
          {read.isFetching ? "Reading what can go…" : "Nothing can go now."}
        </p>
      ) : null}
      <DialogLines>
        {groups.map(({ id, bytes: size }) => (
          <div key={id} className="flex min-h-11 items-center gap-5 py-2">
            <Checkbox
              id={`${fieldId}-${id}`}
              aria-describedby={`${fieldId}-${id}-detail`}
              checked={!left.includes(id)}
              onCheckedChange={(checked) => {
                setLeft(
                  checked === true
                    ? left.filter((one) => one !== id)
                    : [...left, id],
                );
              }}
            />
            <Label
              htmlFor={`${fieldId}-${id}`}
              className="block flex-1 cursor-pointer"
            >
              <span className="block text-item">{GROUP_TEXTS[id].name}</span>
              <span
                id={`${fieldId}-${id}-detail`}
                className="mt-0.5 block text-item-detail-muted"
              >
                {GROUP_TEXTS[id].detail}
              </span>
            </Label>
            <DialogSize bytes={size} />
          </div>
        ))}
      </DialogLines>
    </ConfirmDialog>
  );
}

function staysBy(moves: readonly MoveStatus[]) {
  const held = moves.flatMap((move) =>
    move.reason === null ? [] : [{ ...move, reason: move.reason }],
  );
  return [...Map.groupBy(held, ({ reason }) => reason)];
}

export function WhyTheyStayDialog({
  kind: asked,
  organisationId,
  opener,
  onClose,
}: {
  kind: DeviceKind;
  organisationId: string | null;
  opener: HTMLElement | null;
  onClose: () => void;
}) {
  const moves = (useMoveStatuses().data?.moves ?? []).filter(
    (move) =>
      move.kind === asked &&
      move.state === "stays" &&
      (organisationId === null || move.organisationId === organisationId),
  );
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
        showCloseButton={false}
        returnFocusTo={opener}
        className="sm:max-w-120"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">
            Why they stay on {THIS_DEVICE.device}
          </DialogTitle>
          <DialogDescription scale="dialog">
            Nothing leaves before the server is proven to hold all of it.
            Verdikt tries again by itself.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <DialogLines>
            {staysBy(moves).map(([reason, held]) => (
              <SettingLine
                key={reason}
                title={moveReasonText(reason, asked)}
                detail={
                  <>
                    {held.slice(0, NAMED_AT_MOST).map((move) => (
                      <div key={move.id} className="wrap-anywhere">
                        {move.taskTitle === null || move.taskTitle === move.name
                          ? move.name
                          : `${move.taskTitle}: ${move.name}`}
                      </div>
                    ))}
                    {held.length > NAMED_AT_MOST ? (
                      <div>
                        And {formatCount(held.length - NAMED_AT_MOST)} more.
                      </div>
                    ) : null}
                  </>
                }
              >
                <DialogSize bytes={bytesOf(held)} />
              </SettingLine>
            ))}
          </DialogLines>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" size="sm">
              Close
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
