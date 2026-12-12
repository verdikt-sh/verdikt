export interface PeriodEndingToday {
  days: number;
  now: Date;
}

export function periodStart({ days, now }: PeriodEndingToday): Date {
  return midnightBefore(now, days - 1);
}

export function previousPeriodStart({ days, now }: PeriodEndingToday): Date {
  return midnightBefore(now, 2 * days - 1);
}

function midnightBefore(now: Date, days: number): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days),
  );
}
