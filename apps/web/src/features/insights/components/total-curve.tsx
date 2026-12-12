import type { InsightsStorage } from "@repo/sdk";

import { niceScale } from "~/features/insights/lib/nice-scale";
import { formatUtcDay } from "~/lib/date-format";
import { formatStoredBytes } from "~/lib/format";

type Day = InsightsStorage["curve"][number];

type Point = { day: string; bytes: number; x: number; y: number };

type TotalCurveProps = { days: readonly Day[]; first: Day; last: Day };

const DATES_SHOWN = 3;

function dateOf(day: string): string {
  return formatUtcDay(Date.parse(day));
}

function datesOf(points: readonly Point[]): readonly Point[] {
  const shown = new Set(
    Array.from({ length: DATES_SHOWN }, (_, index) =>
      Math.round(((points.length - 1) * (index + 1)) / DATES_SHOWN),
    ),
  );
  return points.filter((_, index) => shown.has(index));
}

export function TotalCurve({ days, first, last }: TotalCurveProps) {
  const { top, ticks } = niceScale(
    Math.max(0, ...days.map(({ bytes }) => bytes)),
  );
  const start = Date.parse(first.day);
  const span = Date.parse(last.day) - start;
  const points = days.map(({ day, bytes }) => ({
    day,
    bytes,
    x: ((Date.parse(day) - start) / span) * 100,
    y: (1 - bytes / top) * 100,
  }));
  const line = points.map(({ x, y }) => `${String(x)},${String(y)}`).join(" ");
  const end = `${String((1 - last.bytes / top) * 100)}%`;
  return (
    <figure className="pt-2">
      <figcaption className="sr-only">
        {`Total stored: ${formatStoredBytes(first.bytes)} on ${dateOf(first.day)}, ${formatStoredBytes(last.bytes)} on ${dateOf(last.day)}`}
      </figcaption>
      <div aria-hidden="true">
        <div className="relative h-40">
          <div className="absolute inset-y-0 right-16 left-0 flex flex-col justify-between">
            {ticks.map((tick) => (
              <div key={tick} className="flex h-0 items-center gap-2">
                <span className="w-14 shrink-0 text-right text-item-detail-muted whitespace-nowrap tabular-nums">
                  {tick === 0 ? "0" : formatStoredBytes(tick)}
                </span>
                <span className="flex-1 border-t" />
              </div>
            ))}
          </div>
          <div className="absolute inset-x-16 inset-y-0">
            <svg className="size-full overflow-visible">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none">
                <polygon
                  points={`0,100 ${line} 100,100`}
                  className="fill-primary/10"
                />
                <polyline
                  points={line}
                  vectorEffect="non-scaling-stroke"
                  className="fill-none stroke-primary stroke-2"
                />
              </svg>
              <circle cx="100%" cy={end} r="4" className="fill-primary" />
              <text
                x="100%"
                y={end}
                dx="8"
                dominantBaseline="central"
                className="fill-foreground text-item-detail-muted tabular-nums"
              >
                {formatStoredBytes(last.bytes)}
              </text>
            </svg>
          </div>
        </div>
        <svg className="mx-16 mt-2 h-5 w-[calc(100%-8rem)] overflow-visible">
          {datesOf(points).map(({ day, x }) => (
            <text
              key={day}
              x={`${String(x)}%`}
              y="50%"
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-muted-foreground text-item-detail-muted"
            >
              {dateOf(day)}
            </text>
          ))}
        </svg>
      </div>
    </figure>
  );
}
