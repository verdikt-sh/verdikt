import {
  type PeriodEndingToday,
  periodStart,
} from "~/insights/domain/period/period-start";

const DAY_MS = 86_400_000;

const DAYS_IN_A_WEEK = 7;

const MOST_DAILY_BARS = 100;

export interface DayCount {
  day: string;
  uses: number;
}

function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function usesPerDay(
  period: PeriodEndingToday,
  counts: readonly DayCount[],
): DayCount[] {
  const first = periodStart(period).getTime();
  const step = (period.days > MOST_DAILY_BARS ? DAYS_IN_A_WEEK : 1) * DAY_MS;
  const uses = new Map(counts.map((count) => [count.day, count.uses]));
  const bars: DayCount[] = [];
  for (
    let day = new Date(dayOf(period.now)).getTime();
    day >= first;
    day -= step
  ) {
    const start = Math.max(first, day - step + DAY_MS);
    bars.unshift({
      day: dayOf(new Date(start)),
      uses: usesBetween(uses, { start, end: day }),
    });
  }
  return bars;
}

function usesBetween(
  uses: ReadonlyMap<string, number>,
  { start, end }: { start: number; end: number },
): number {
  let total = 0;
  for (let day = start; day <= end; day += DAY_MS) {
    total += uses.get(dayOf(new Date(day))) ?? 0;
  }
  return total;
}
