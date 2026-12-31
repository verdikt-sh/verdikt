import { DAYS_IN_A_MONTH } from "~/storage/domain/storage-growth/storage-growth";
import type { StorageLimits, WhenFull } from "~/storage/domain/storage-policy";
import { STORED_KINDS } from "~/storage/domain/stored-kind";

const ALERT_PERCENT = 80;

export const ALERT_SUBJECTS = [...STORED_KINDS, "total", "disk"] as const;

export type AlertSubject = (typeof ALERT_SUBJECTS)[number];

export interface MeasuredSubject {
  subject: AlertSubject;
  bytes: number;
  limit: number | null;
  perMonth: number | null;
  whenFull: WhenFull;
}

export interface LimitedSubject extends MeasuredSubject {
  limit: number;
}

interface MeasuredAlerts {
  measured: readonly MeasuredSubject[];
  open: readonly AlertSubject[];
}

export interface MovedAlerts {
  opened: AlertSubject[];
  closed: AlertSubject[];
}

export function isLimited<Measured extends { limit: number | null }>(
  subject: Measured,
): subject is Measured & { limit: number } {
  return subject.limit !== null && subject.limit > 0;
}

export function percentOf({
  bytes,
  limit,
}: Pick<LimitedSubject, "bytes" | "limit">): number {
  return Math.floor((bytes * 100) / limit);
}

export function runsOut({
  bytes,
  limit,
}: Pick<MeasuredSubject, "bytes" | "limit">): boolean {
  return (
    limit !== null && limit > 0 && percentOf({ bytes, limit }) >= ALERT_PERCENT
  );
}

export function limitOf({
  keep,
  maxBytes,
}: Pick<StorageLimits, "keep" | "maxBytes">): number | null {
  return keep ? maxBytes : null;
}

export function fullInDays({
  bytes,
  limit,
  perMonth,
}: Omit<LimitedSubject, "subject" | "whenFull">): number | null {
  if (perMonth === null || perMonth <= 0) {
    return null;
  }
  const left = Math.max(0, limit - bytes);
  return Math.ceil((left * DAYS_IN_A_MONTH) / perMonth);
}

export function movedAlerts({ measured, open }: MeasuredAlerts): MovedAlerts {
  const out = measured.filter(runsOut).map(({ subject }) => subject);
  return {
    opened: out.filter((subject) => !open.includes(subject)),
    closed: open.filter((subject) => !out.includes(subject)),
  };
}
