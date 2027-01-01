import type { MoveStatuses, PendingRemovals } from "@repo/sdk";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import {
  bytesOf,
  ITEMS,
  removalTimeText,
} from "~/features/settings/lib/stored-item-words";
import { formatLongDay } from "~/lib/date-format";
import { formatCounted, formatStoredBytes } from "~/lib/format";
import { THIS_DEVICE } from "~/lib/secret-place";

type Move = MoveStatuses["moves"][number];

type Removal = PendingRemovals["removals"][number];

function WarningNote({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) {
  return (
    <div className="mt-1 flex items-baseline gap-x-1 text-row">
      <span className="text-warning">{text}</span>
      {children}
    </div>
  );
}

export function PendingRemovalNote({
  removal,
  of,
  onUndo,
}: {
  removal: Removal;
  of: string;
  onUndo: () => void;
}) {
  const when = removalTimeText(removal);
  return (
    <WarningNote text={`Deletes ${formatStoredBytes(removal.bytes)} ${when}`}>
      <Button
        variant="ghost"
        size="note"
        aria-label={`Undo the deletion of ${of} planned ${when}`}
        onClick={onUndo}
      >
        Undo
      </Button>
    </WarningNote>
  );
}

function leavingText(moves: readonly Move[]): string | null {
  const times = moves.flatMap(({ leavesAt }) =>
    leavesAt === null ? [] : [Date.parse(leavesAt)],
  );
  if (times.length === 0) {
    return null;
  }
  const days = new Set(times.map(formatLongDay));
  const first = formatLongDay(Math.min(...times));
  const when = days.size === 1 ? `on ${first}` : `from ${first}`;
  return `${formatStoredBytes(bytesOf(moves))} checked, leaves ${THIS_DEVICE.device} ${when}`;
}

export function MoveNotes({
  moves,
  of,
  onSeeWhy,
}: {
  moves: readonly Move[];
  of: string;
  onSeeWhy: (opener: HTMLElement) => void;
}) {
  const leaving = leavingText(moves.filter(({ state }) => state === "waits"));
  const staying = moves.filter(({ state }) => state === "stays").length;
  const stays = staying === 1 ? "stays" : "stay";
  return (
    <>
      {leaving === null ? null : (
        <p className="mt-0.5 text-row text-foreground">{leaving}</p>
      )}
      {staying === 0 ? null : (
        <WarningNote
          text={`${formatCounted(staying, ITEMS)} ${stays} here for now`}
        >
          <Button
            variant="ghost"
            size="note"
            aria-label={`See why ${of} ${stays} here`}
            onClick={(event) => {
              onSeeWhy(event.currentTarget);
            }}
          >
            See why
          </Button>
        </WarningNote>
      )}
    </>
  );
}
