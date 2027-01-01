import type { InsightsStorage } from "@repo/sdk";

import { formatUtcDay, formatUtcMonth } from "~/lib/date-format";

type Day = Pick<InsightsStorage["curve"][number], "day">;

export type CurveLabel = { x: number; text: string };

const DAY_MS = 86_400_000;

const MONTHS_FROM_DAYS = 60;

const MOST_LABELS = 5;

const CLOSEST = 12;

function monthOf(day: string): string {
  return day.slice(0, 7);
}

function startsMonth(days: readonly Day[], index: number): boolean {
  const before = days[index - 1];
  const at = days[index];
  return (
    at !== undefined &&
    (before === undefined || monthOf(before.day) !== monthOf(at.day))
  );
}

function thinned(labels: readonly CurveLabel[]): CurveLabel[] {
  const stride = Math.ceil(labels.length / MOST_LABELS);
  return labels.filter((_, index) => index % stride === 0);
}

function withRoom(labels: readonly CurveLabel[]): CurveLabel[] {
  return labels.reduce<CurveLabel[]>((kept, label) => {
    const before = kept.at(-1);
    return before !== undefined && label.x - before.x < CLOSEST
      ? kept
      : [...kept, label];
  }, []);
}

export function curveLabels(days: readonly Day[], today: string): CurveLabel[] {
  const first = days[0];
  const last = days.at(-1);
  if (first === undefined || last === undefined || first.day === last.day) {
    return [];
  }
  const start = Date.parse(first.day);
  const span = Date.parse(last.day) - start;
  const byMonth = span > MONTHS_FROM_DAYS * DAY_MS;
  const stride = Math.ceil(days.length / (MOST_LABELS - 1));
  const labels = days.flatMap(({ day }, index) => {
    const isLabelled = byMonth
      ? startsMonth(days, index)
      : index % stride === 0;
    const time = Date.parse(day);
    return isLabelled
      ? [
          {
            x: ((time - start) / span) * 100,
            text: byMonth ? formatUtcMonth(time) : formatUtcDay(time),
          },
        ]
      : [];
  });
  return [
    ...thinned(withRoom(labels)).filter(({ x }) => 100 - x >= CLOSEST),
    {
      x: 100,
      text: last.day === today ? "Today" : formatUtcDay(Date.parse(last.day)),
    },
  ];
}
