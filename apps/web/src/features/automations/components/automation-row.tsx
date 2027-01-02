import type { Automation } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";

import { OccurrenceMark } from "~/components/occurrence-mark";
import { AutomationSwitch } from "~/features/automations/components/automation-switch";
import { StartText } from "~/features/automations/components/start-text";
import {
  failureWords,
  looksWords,
  nextLookWords,
  troubleOf,
} from "~/features/automations/lib/trigger-words";
import { useNow } from "~/hooks/use-now";
import { isSaved } from "~/lib/automation-cache";
import { flowTokenOf } from "~/lib/automation-state";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/format";
import { momentWords } from "~/lib/moment";
import { lastRunText, occurrenceMark } from "~/lib/occurrence-words";
import { THIS_DEVICE } from "~/lib/secret-place";

type AutomationRowProps = { automation: Automation };

type NextWords = { text: string; muted: boolean; notes: string[] };

export const AUTOMATION_COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_32px] items-center gap-x-3 px-3 @3xl:grid-cols-[minmax(0,1fr)_176px_192px_192px_32px]";

function LastRun({
  automation: { lastRun, enabled, runsHere },
}: AutomationRowProps) {
  const now = useNow();
  if (lastRun === null) {
    return (
      <span className="block truncate text-intro-muted">
        {runsHere ? "No run yet" : `None on ${THIS_DEVICE.device}`}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "flex min-w-0 items-center gap-2",
        enabled ? "text-item" : "text-intro-muted",
      )}
    >
      <OccurrenceMark
        mark={occurrenceMark(lastRun)}
        label={lastRun.status === "done" ? "Done" : undefined}
      />
      <span className="truncate">{lastRunText(lastRun, now)}</span>
    </span>
  );
}

function lookWords(
  everyMinutes: number,
  { reading, now }: { reading: Automation["reading"]; now: Date },
): NextWords {
  const failure = reading === null ? null : failureWords(reading);
  const nextLookAt = reading?.nextLookAt ?? null;
  return failure === null
    ? { text: looksWords(everyMinutes), muted: true, notes: [] }
    : {
        text: failure,
        muted: false,
        notes:
          nextLookAt === null
            ? []
            : [`Next look ${nextLookWords(nextLookAt, now)}`],
      };
}

function nextOf(
  { enabled, starts, reading, nextRunAt }: Automation,
  now: Date,
): NextWords | null {
  if (!enabled) {
    return { text: "Off", muted: true, notes: [] };
  }
  if (starts.kind === "tool") {
    return lookWords(starts.everyMinutes, { reading, now });
  }
  return nextRunAt === null
    ? null
    : { text: momentWords(new Date(nextRunAt), now), muted: true, notes: [] };
}

function Next({ automation }: AutomationRowProps) {
  const now = useNow();
  const trouble = troubleOf(automation);
  const queued = automation.enabled ? (automation.reading?.queued ?? 0) : 0;
  const next = nextOf(automation, now);
  if (trouble === null && next === null) {
    return null;
  }
  const notes = [
    ...(trouble === null ? (next?.notes ?? []) : []),
    ...(queued === 0 ? [] : [`${formatCount(queued)} queued`]),
  ].join(" · ");
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-4 @3xl:flex-col @3xl:flex-nowrap @3xl:items-stretch">
      {trouble === null ? (
        <span
          className={cn(
            "block truncate tabular-nums",
            next?.muted === true ? "text-intro-muted" : "text-item",
          )}
        >
          {next?.text}
        </span>
      ) : (
        <span
          title={trouble}
          className="flex min-w-0 items-center gap-2 text-item"
        >
          <TriangleAlert
            aria-hidden="true"
            className="size-3.5 shrink-0 text-warning"
          />
          <span className="truncate">{trouble}</span>
        </span>
      )}{" "}
      {notes !== "" && (
        <span className="block truncate text-detail-muted tabular-nums">
          {notes}
        </span>
      )}
    </span>
  );
}

export function AutomationRow({ automation }: AutomationRowProps) {
  const { id, name, flow, starts, enabled, repoMissing } = automation;
  const saved = isSaved(automation);
  return (
    <div
      role="listitem"
      aria-busy={saved ? undefined : true}
      className={cn(
        AUTOMATION_COLUMNS,
        "relative min-h-13 border-b py-1.5 @3xl:h-13 @3xl:py-0",
        saved && "hover:bg-accent/50 has-[a:focus-visible]:bg-accent/50",
      )}
    >
      <span className="min-w-0">
        {saved ? (
          <Link
            to="/automations/$automationId"
            params={{ automationId: id }}
            className="block truncate text-item-title outline-none after:absolute after:inset-0"
          >
            {name}
          </Link>
        ) : (
          <span className="block truncate text-item-title">{name}</span>
        )}
        <span className="block truncate font-mono text-detail-muted">
          {flowTokenOf(flow)}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 @3xl:hidden">
          <LastRun automation={automation} />
          {(enabled || troubleOf(automation) !== null) && (
            <Next automation={automation} />
          )}
          <span className="min-w-0">
            <StartText starts={starts} />
          </span>
        </span>
      </span>
      <span className="hidden min-w-0 @3xl:block">
        <StartText starts={starts} />
      </span>
      <span className="hidden min-w-0 @3xl:block">
        <LastRun automation={automation} />
      </span>
      <span className="hidden min-w-0 @3xl:block">
        <Next automation={automation} />
      </span>
      <span className="relative flex">
        {!repoMissing && <AutomationSwitch automation={automation} />}
      </span>
    </div>
  );
}
