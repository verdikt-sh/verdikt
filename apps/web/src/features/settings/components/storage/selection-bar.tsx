import type { StoredItem } from "@repo/sdk";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  bytesOf,
  comesBack,
  ITEMS,
} from "~/features/settings/lib/stored-item-words";
import { formatCount, formatCounted, formatStoredBytes } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

export type SelectionParts = {
  local: readonly StoredItem[];
  removable: readonly StoredItem[];
  remote: readonly StoredItem[];
};

type LocalActionsProps = {
  local: readonly StoredItem[];
  removable: readonly StoredItem[];
  onKeep: () => void;
  onStopKeeping: (opener: HTMLElement) => void;
  onRemove: (opener: HTMLElement) => void;
};

type SelectionBarProps = {
  count: number;
  bytes: number;
  parts: SelectionParts | null;
  hasFailed: boolean;
  onRetry: () => void;
  onBringBack: () => void;
  onKeep: () => void;
  onStopKeeping: (opener: HTMLElement) => void;
  onRemove: (opener: HTMLElement) => void;
  onClear: () => void;
};

function LocalActions({
  local,
  removable,
  onKeep,
  onStopKeeping,
  onRemove,
}: LocalActionsProps) {
  const isKept = local.every((item) => item.isKept);
  const isPinned = local.some(({ pins }) => pins.length > 0);
  const kept = local.filter((item) => item.isKept).length;
  const fixed = local.length - removable.length - kept;
  const variant = removable.every(comesBack) ? "outline" : "destructive";
  return (
    <>
      {isKept && !isPinned ? (
        <span className="text-item-detail-muted">
          Always kept by an exception you made in Storage
        </span>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={(event) => {
            if (isKept) {
              onStopKeeping(event.currentTarget);
            } else {
              onKeep();
            }
          }}
        >
          {isKept ? "Stop always keeping" : "Always keep"}
        </Button>
      )}
      {removable.length === 0 ? null : (
        <Button
          variant={variant}
          size="sm"
          onClick={(event) => {
            onRemove(event.currentTarget);
          }}
        >
          Remove {formatStoredBytes(bytesOf(removable))} from{" "}
          {THIS_DEVICE.device}
        </Button>
      )}
      {kept === 0 || (isKept && !isPinned) ? null : (
        <span className="text-item-detail-muted">
          {formatCounted(kept, ITEMS)} {kept === 1 ? "is" : "are"} always kept
        </span>
      )}
      {fixed === 0 ? null : (
        <span className="text-item-detail-muted">
          {formatCounted(fixed, ITEMS)} cannot be removed here
        </span>
      )}
    </>
  );
}

export function SelectionBar({
  count,
  bytes,
  parts,
  hasFailed,
  onRetry,
  onBringBack,
  onKeep,
  onStopKeeping,
  onRemove,
  onClear,
}: SelectionBarProps) {
  return (
    <Card
      role="region"
      aria-label="Selection"
      size="panel"
      lift="raised"
      className="sticky bottom-4 z-10 mx-auto mt-4 w-fit max-w-full"
    >
      <div className="flex flex-wrap items-center gap-2 p-2 pl-4">
        <span role="status" className="text-item tabular-nums">
          {formatCount(count)} selected, {formatStoredBytes(bytes)}
        </span>
        {parts === null && hasFailed ? (
          <>
            <span role="alert" className="text-item-detail-muted">
              {MESSAGES["DEVICE_STORAGE.REST_NOT_LOADED"].text}
            </span>
            <Button variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </>
        ) : null}
        {parts === null && !hasFailed ? (
          <span className="text-item-detail-muted">Reading the list…</span>
        ) : null}
        {parts === null ? null : (
          <>
            {parts.remote.length === 0 ? null : (
              <Button size="sm" onClick={onBringBack}>
                Download {formatStoredBytes(bytesOf(parts.remote))}
              </Button>
            )}
            {parts.local.length === 0 ? null : (
              <LocalActions
                local={parts.local}
                removable={parts.removable}
                onKeep={onKeep}
                onStopKeeping={onStopKeeping}
                onRemove={onRemove}
              />
            )}
          </>
        )}
        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear
        </Button>
      </div>
    </Card>
  );
}
