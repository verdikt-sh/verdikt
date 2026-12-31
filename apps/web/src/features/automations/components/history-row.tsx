import type { Occurrence } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import { OccurrenceMark } from "~/components/occurrence-mark";
import { EventCell } from "~/features/automations/components/event-cell";
import { runDestination } from "~/features/automations/lib/run-destination";
import { useNow } from "~/hooks/use-now";
import { cn } from "~/lib/cn";
import { formatDuration } from "~/lib/format";
import { momentWords } from "~/lib/moment";
import {
  occurrenceMark,
  type OccurrenceMark as Mark,
  occurrenceText,
} from "~/lib/occurrence-words";

type HistoryRowProps = { occurrence: Occurrence; byEvent: boolean };

const NOW_MS = 60_000;

const TEXT_COLOURS = {
  done: "text-muted-foreground",
  passed: "text-muted-foreground",
  failed: "text-destructive",
  asks: "",
  working: "",
} as const satisfies Record<Mark, string>;

const ROW =
  "grid min-h-10 grid-cols-[14px_minmax(0,1fr)_auto_14px] items-center gap-x-3 border-b px-3 text-item";

const BY_DATE = "@2xl:grid-cols-[14px_148px_minmax(0,1fr)_48px_14px]";

const BY_EVENT = "@2xl:grid-cols-[14px_minmax(0,3fr)_minmax(0,2fr)_48px_14px]";

function durationOf({ startedAt, endedAt }: Occurrence): string | null {
  return startedAt === null || endedAt === null
    ? null
    : formatDuration(Date.parse(endedAt) - Date.parse(startedAt));
}

function whenOf(occurrence: Occurrence, now: Date): string {
  const at = new Date(occurrence.namedAt);
  return occurrenceMark(occurrence) === "working" &&
    now.getTime() - at.getTime() < NOW_MS
    ? "Now"
    : momentWords(at, now);
}

function Cells({ occurrence, byEvent }: HistoryRowProps) {
  const now = useNow();
  const mark = occurrenceMark(occurrence);
  const text = occurrenceText(occurrence);
  return (
    <>
      <OccurrenceMark mark={mark} />
      <span className="flex min-w-0 flex-col py-1.5 @2xl:contents">
        {byEvent ? (
          <EventCell run={occurrence} />
        ) : (
          <span className="truncate tabular-nums">
            {whenOf(occurrence, now)}
          </span>
        )}
        <span
          className={cn(
            occurrence.skipReason === "unfit" ? "@2xl:py-1.5" : "truncate",
            TEXT_COLOURS[mark],
          )}
          title={text}
        >
          {text}
        </span>
      </span>
      <span className="text-right text-detail-muted tabular-nums">
        {durationOf(occurrence)}
      </span>
    </>
  );
}

export function HistoryRow({ occurrence, byEvent }: HistoryRowProps) {
  const row = cn(ROW, byEvent ? BY_EVENT : BY_DATE);
  const destination = runDestination(occurrence);
  if (destination === null) {
    return (
      <div role="listitem" className={row}>
        <Cells occurrence={occurrence} byEvent={byEvent} />
        <span />
      </div>
    );
  }
  return (
    <div role="listitem">
      <Link
        {...destination}
        className={cn(
          row,
          "outline-none hover:bg-accent/50 focus-visible:bg-accent/50",
        )}
      >
        <Cells occurrence={occurrence} byEvent={byEvent} />
        <ChevronRight
          aria-hidden="true"
          className="size-3.5 text-muted-foreground"
        />
      </Link>
    </div>
  );
}
