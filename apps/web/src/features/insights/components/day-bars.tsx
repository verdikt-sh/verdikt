import type { InsightsDay } from "@repo/sdk";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { niceScale } from "~/features/insights/lib/nice-scale";
import { formatUtcDay } from "~/lib/date-format";
import { formatCount } from "~/lib/format";

type DayBarsProps = {
  label: string;
  days: readonly InsightsDay[];
  weekly: boolean;
};

const DATES_SHOWN = 5;

function dateOf(day: string): string {
  return formatUtcDay(Date.parse(day));
}

function labelOf({ day, uses }: InsightsDay, weekly: boolean): string {
  const count = `${formatCount(uses)} ${uses === 1 ? "use" : "uses"}`;
  return `${weekly ? "Week of " : ""}${dateOf(day)}: ${count}`;
}

export function DayBars({ label, days, weekly }: DayBarsProps) {
  const { top, ticks } = niceScale(
    Math.max(0, ...days.map(({ uses }) => uses)),
  );
  return (
    <div className="pt-2">
      <div className="relative h-40">
        <div
          aria-hidden="true"
          className="absolute inset-0 flex flex-col justify-between"
        >
          {ticks.map((tick) => (
            <div key={tick} className="flex h-0 items-center gap-2">
              <span className="w-8 shrink-0 text-right text-item-detail-muted tabular-nums">
                {formatCount(tick)}
              </span>
              <span className="flex-1 border-t" />
            </div>
          ))}
        </div>
        <ul
          aria-label={label}
          className="absolute inset-y-0 right-0 left-10 flex gap-px @lg:gap-0.5"
        >
          {days.map((day) => (
            <li key={day.day} className="flex min-w-0 flex-1">
              <Bar
                label={labelOf(day, weekly)}
                height={`${String((day.uses / top) * 100)}%`}
              />
            </li>
          ))}
        </ul>
      </div>
      <Dates days={days} />
    </div>
  );
}

function Bar({ label, height }: { label: string; height: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex min-w-0 flex-1 items-end hover:bg-muted">
          <span className="sr-only">{label}</span>
          <svg
            aria-hidden="true"
            width="100%"
            height={height}
            className="fill-primary"
          >
            <rect width="100%" height="100%" rx="2" />
          </svg>
        </div>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function Dates({ days }: { days: readonly InsightsDay[] }) {
  const stride = Math.ceil(days.length / DATES_SHOWN);
  return (
    <div aria-hidden="true" className="mt-2 ml-10 flex h-5 gap-px @lg:gap-0.5">
      {days.map(({ day }, index) => (
        <span key={day} className="relative min-w-0 flex-1">
          {index % stride === Math.floor(stride / 2) ? (
            <span className="absolute left-1/2 -translate-x-1/2 text-item-detail-muted whitespace-nowrap">
              {dateOf(day)}
            </span>
          ) : null}
        </span>
      ))}
    </div>
  );
}
