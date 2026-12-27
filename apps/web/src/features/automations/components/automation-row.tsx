import type { Automation } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";

import { OccurrenceMark } from "~/components/occurrence-mark";
import { AutomationSwitch } from "~/features/automations/components/automation-switch";
import { useNow } from "~/hooks/use-now";
import { isSaved } from "~/lib/automation-cache";
import { flowTokenOf, needOf } from "~/lib/automation-state";
import { cn } from "~/lib/cn";
import { momentWords } from "~/lib/moment";
import { lastRunText, occurrenceMark } from "~/lib/occurrence-words";
import { scheduleWords } from "~/lib/schedule";
import { THIS_DEVICE } from "~/lib/secret-place";

type AutomationRowProps = { automation: Automation };

export const AUTOMATION_COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_32px] items-center gap-x-3 px-3 @3xl:grid-cols-[minmax(0,1fr)_176px_208px_136px_32px]";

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

function NextRun({ automation }: AutomationRowProps) {
  const now = useNow();
  const { enabled, nextRunAt } = automation;
  const need = needOf(automation);
  if (need !== null) {
    return (
      <span className="flex min-w-0 items-center gap-2 text-item">
        <TriangleAlert
          aria-hidden="true"
          className="size-3.5 shrink-0 text-warning"
        />
        <span className="truncate">{need}</span>
      </span>
    );
  }
  return (
    <span className="block truncate text-intro-muted tabular-nums">
      {!enabled
        ? "Off"
        : nextRunAt !== null && momentWords(new Date(nextRunAt), now)}
    </span>
  );
}

export function AutomationRow({ automation }: AutomationRowProps) {
  const { id, name, flow, cron, enabled, repoMissing } = automation;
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
          {(enabled || needOf(automation) !== null) && (
            <NextRun automation={automation} />
          )}
          <span className="truncate text-intro-muted">
            {scheduleWords(cron)}
          </span>
        </span>
      </span>
      <span className="hidden truncate text-intro-muted @3xl:block">
        {scheduleWords(cron)}
      </span>
      <span className="hidden min-w-0 @3xl:block">
        <LastRun automation={automation} />
      </span>
      <span className="hidden min-w-0 @3xl:block">
        <NextRun automation={automation} />
      </span>
      <span className="relative flex">
        {!repoMissing && <AutomationSwitch automation={automation} />}
      </span>
    </div>
  );
}
