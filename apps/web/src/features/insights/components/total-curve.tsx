import type { InsightsStorage } from "@repo/sdk";
import { type PointerEvent, useState } from "react";

import { PointTooltip } from "~/components/ui/point-tooltip";
import { type CurveLabel, curveLabels } from "~/features/insights/lib/curve";
import { niceScale } from "~/features/insights/lib/nice-scale";
import { useNow } from "~/hooks/use-now";
import { formatUtcDay } from "~/lib/date-format";
import { formatStoredBytes } from "~/lib/format";

type Day = InsightsStorage["curve"][number];

type Point = { day: string; bytes: number; x: number; y: number };

type TotalCurveProps = { days: readonly Day[]; first: Day; last: Day };

const STEPS = 2;

function dateOf(day: string): string {
  return formatUtcDay(Date.parse(day));
}

function tickLabel(tick: number, top: number): string {
  return tick === 0
    ? formatStoredBytes(top).replace(/^[\d.,]+/u, "0")
    : formatStoredBytes(tick);
}

function nearestTo(points: readonly Point[], x: number): Point | null {
  return points.reduce<Point | null>(
    (nearest, point) =>
      nearest === null || Math.abs(point.x - x) < Math.abs(nearest.x - x)
        ? point
        : nearest,
    null,
  );
}

function anchorOf(label: CurveLabel): "start" | "middle" | "end" {
  if (label.x === 0) {
    return "start";
  }
  return label.x === 100 ? "end" : "middle";
}

export function TotalCurve({ days, first, last }: TotalCurveProps) {
  const today = useNow().toISOString().slice(0, 10);
  const [pointed, setPointed] = useState<Point | null>(null);
  const [mark, setMark] = useState<SVGCircleElement | null>(null);
  const { top, ticks } = niceScale(
    Math.max(0, ...days.map(({ bytes }) => bytes)),
    STEPS,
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
  const point = (event: PointerEvent<HTMLElement>): void => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setPointed(nearestTo(points, ((event.clientX - left) / width) * 100));
  };
  return (
    <figure className="pt-1">
      <figcaption className="sr-only">
        {`Total stored: ${formatStoredBytes(first.bytes)} on ${dateOf(first.day)}, ${formatStoredBytes(last.bytes)} on ${dateOf(last.day)}`}
      </figcaption>
      <div aria-hidden="true">
        <div className="relative h-40">
          <div className="absolute inset-0 flex flex-col justify-between">
            {ticks.map((tick) => (
              <div key={tick} className="flex h-0 items-center gap-2">
                <span className="w-12 shrink-0 text-item-detail-muted whitespace-nowrap tabular-nums">
                  {tickLabel(tick, top)}
                </span>
                <span className="flex-1 border-t" />
              </div>
            ))}
          </div>
          <div
            data-slot="curve-plot"
            className="absolute inset-y-0 right-2 left-14"
            onPointerMove={point}
            onPointerLeave={() => {
              setPointed(null);
            }}
          >
            <svg className="size-full overflow-visible">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none">
                <polyline
                  points={line}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                  className="fill-none stroke-primary stroke-2"
                />
              </svg>
              <circle cx="100%" cy={end} r="4" className="fill-primary" />
              {pointed !== null && (
                <>
                  <line
                    x1={`${String(pointed.x)}%`}
                    x2={`${String(pointed.x)}%`}
                    y1="0"
                    y2="100%"
                    className="stroke-border"
                  />
                  <circle
                    ref={setMark}
                    cx={`${String(pointed.x)}%`}
                    cy={`${String(pointed.y)}%`}
                    r="4"
                    className="fill-primary stroke-card stroke-2"
                  />
                </>
              )}
            </svg>
          </div>
        </div>
        <svg className="mt-2 mr-2 ml-14 h-5 w-[calc(100%-4rem)] overflow-visible">
          {curveLabels(days, today).map((label) => (
            <text
              key={label.x}
              x={`${String(label.x)}%`}
              y="50%"
              textAnchor={anchorOf(label)}
              dominantBaseline="central"
              className="fill-muted-foreground text-item-detail-muted"
            >
              {label.text}
            </text>
          ))}
        </svg>
      </div>
      {pointed !== null && (
        <PointTooltip key={pointed.day} anchor={mark}>
          <span>{formatStoredBytes(pointed.bytes)}</span>
          <span>{dateOf(pointed.day)}</span>
        </PointTooltip>
      )}
    </figure>
  );
}
