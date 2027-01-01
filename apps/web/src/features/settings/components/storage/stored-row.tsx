import type { StoredItem } from "@repo/sdk";
import { Pin } from "lucide-react";
import { type MouseEvent, useEffect } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { usedText } from "~/features/settings/lib/stored-item-words";
import { cn } from "~/lib/cn";
import { formatStoredBytes } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

const COLUMNS = {
  wide: "grid grid-cols-[2rem_minmax(9rem,1fr)_minmax(9rem,1.5fr)_13.5rem_7rem_5.5rem] items-center *:min-w-0 *:px-2",
  narrow:
    "grid grid-cols-[2rem_minmax(12.5rem,1fr)_minmax(8rem,1fr)_13.5rem] items-center *:min-w-0 *:px-2",
} as const;

type ItemRowProps = {
  item: StoredItem;
  canPick: boolean;
  isPicked: boolean;
  what: string;
  where: string;
  now: number;
  isNarrow: boolean;
  onPick: (picked: boolean, extend: boolean) => void;
};

export function columnsOf(isNarrow: boolean): string {
  return isNarrow ? COLUMNS.narrow : COLUMNS.wide;
}

export function GroupRow({
  name,
  bytes,
  isNarrow,
}: {
  name: string;
  bytes: number;
  isNarrow: boolean;
}) {
  return (
    <div
      role="row"
      className={cn(columnsOf(isNarrow), "h-full pt-2 text-item")}
    >
      <div role="cell" />
      <div
        role="rowheader"
        title={name}
        className={cn("truncate font-semibold", !isNarrow && "col-span-4")}
      >
        {name}
      </div>
      <div
        role="cell"
        className={cn("font-semibold tabular-nums", !isNarrow && "text-right")}
      >
        {formatStoredBytes(bytes)}
      </div>
    </div>
  );
}

export function ItemRow({
  item,
  canPick,
  isPicked,
  what,
  where,
  now,
  isNarrow,
  onPick,
}: ItemRowProps) {
  return (
    <div
      role="row"
      aria-selected={canPick ? isPicked : undefined}
      className={cn(
        columnsOf(isNarrow),
        "h-full border-t text-item hover:bg-muted/50 aria-selected:bg-muted",
      )}
    >
      <div role="cell" className="flex">
        {canPick ? (
          <Checkbox
            aria-label={`Select ${item.name}`}
            checked={isPicked}
            onClick={(event: MouseEvent) => {
              onPick(!isPicked, event.shiftKey);
            }}
          />
        ) : null}
      </div>
      <div role="cell">
        <div className="flex items-center gap-2">
          <span title={item.name} className="truncate">
            {item.name}
          </span>
          {item.isKept ? (
            <Badge
              variant="tag"
              className="shrink-0"
              {...(isNarrow ? { title: "Always kept" } : {})}
            >
              <Pin aria-hidden="true" />
              <span className={cn(isNarrow && "sr-only")}>Always kept</span>
            </Badge>
          ) : null}
        </div>
        {isNarrow ? (
          <div className="truncate text-note-muted tabular-nums">
            {formatStoredBytes(item.bytes)}
            {item.lastUsedAt === null ? null : ` · ${usedText(item, now)}`}
          </div>
        ) : null}
      </div>
      <div role="cell" title={what} className="truncate text-muted-foreground">
        {what}
      </div>
      <div role="cell" title={where} className="truncate text-muted-foreground">
        {where}
      </div>
      {isNarrow ? null : (
        <>
          <div role="cell" className="truncate text-muted-foreground">
            {usedText(item, now)}
          </div>
          <div role="cell" className="text-right tabular-nums">
            {formatStoredBytes(item.bytes)}
          </div>
        </>
      )}
    </div>
  );
}

export function MoreRow({
  hasFailed,
  onMore,
}: {
  hasFailed: boolean;
  onMore: () => void;
}) {
  useEffect(() => {
    if (!hasFailed) {
      onMore();
    }
  }, [hasFailed, onMore]);
  return (
    <div
      role={hasFailed ? "alert" : "status"}
      className="flex items-center gap-3 border-t py-2 pr-2 pl-10 text-intro-muted"
    >
      {hasFailed ? (
        <>
          {MESSAGES["DEVICE_STORAGE.REST_NOT_LOADED"].text}
          <Button variant="outline" size="xs" onClick={onMore}>
            Try again
          </Button>
        </>
      ) : (
        <span className="appear-late">Reading the rest…</span>
      )}
    </div>
  );
}
