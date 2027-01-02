import {
  FIXED_KINDS,
  MEASURED_KINDS,
  type MeasuredKindName,
} from "~/storage/domain/stored-kind";

const DAY_MS = 86_400_000;

export const DAYS_IN_A_MONTH = 30;

const COUNTED_LATER: ReadonlySet<MeasuredKindName> = new Set([
  ...FIXED_KINDS,
  "replaced-documents",
]);

export interface KindOnDay {
  day: string;
  kind: MeasuredKindName;
  bytes: number;
}

export interface StoredOnDay {
  day: string;
  bytes: number;
}

export function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function firstDayOf(now: Date, days: number): string {
  return dayOf(new Date(now.getTime() - (days - 1) * DAY_MS));
}

export interface LatestSizes<Measured extends KindOnDay> {
  isMeasured: boolean;
  total: number;
  of: (kind: MeasuredKindName) => Measured | null;
}

export function latestSizes<Measured extends KindOnDay>(
  measures: readonly Measured[],
  now: Date,
): LatestSizes<Measured> {
  const since = firstDayOf(now, DAYS_IN_A_MONTH);
  const recent = measures.filter(({ day }) => day >= since);
  const latest = MEASURED_KINDS.flatMap(
    (kind) => recent.findLast((measure) => measure.kind === kind) ?? [],
  );
  return {
    isMeasured: latest.length > 0,
    total: latest.reduce((sum, { bytes }) => sum + bytes, 0),
    of: (kind) => latest.find((measure) => measure.kind === kind) ?? null,
  };
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function storedPerDay(kinds: readonly KindOnDay[]): StoredOnDay[] {
  const sorted = kinds.toSorted((left, right) =>
    left.day.localeCompare(right.day),
  );
  const latest = new Map<MeasuredKindName, number>(
    sorted
      .toReversed()
      .filter(({ kind }) => COUNTED_LATER.has(kind))
      .map(({ kind, bytes }) => [kind, bytes]),
  );
  const stored = new Map<string, number>();
  for (const { day, kind, bytes } of sorted) {
    latest.set(kind, bytes);
    stored.set(
      day,
      [...latest.values()].reduce((sum, size) => sum + size, 0),
    );
  }
  return [...stored].map(([day, bytes]) => ({ day, bytes }));
}

export function bytesPerMonth(days: readonly StoredOnDay[]): number | null {
  const points = days.map(({ day, bytes }) => ({
    x: Date.parse(day) / DAY_MS,
    y: bytes,
  }));
  const last = points.at(-1)?.x ?? 0;
  const recent = points.filter(({ x }) => x > last - DAYS_IN_A_MONTH);
  if (recent.length < 2) {
    return null;
  }
  const x = mean(recent.map((point) => point.x));
  const y = mean(recent.map((point) => point.y));
  const covariance = mean(recent.map((point) => (point.x - x) * (point.y - y)));
  const variance = mean(recent.map((point) => (point.x - x) ** 2));
  return Math.round((covariance / variance) * DAYS_IN_A_MONTH);
}
