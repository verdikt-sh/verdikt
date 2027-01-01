import { z } from "zod";

export const DEFAULT_LOAD_TIMINGS = {
  sampleMs: 10_000,
  flushMs: 60_000,
  uploadMs: 3_600_000,
  dockerRetryMs: 30_000,
  cwdTtlMs: 3_600_000,
};

export const DEFAULT_LOAD_RETENTION = {
  minuteDays: 7,
  unsentHourDays: 365,
};

export type LoadTimings = typeof DEFAULT_LOAD_TIMINGS;

export type LoadRetention = typeof DEFAULT_LOAD_RETENTION;

export const LOAD_TIMINGS = Symbol("LOAD_TIMINGS");

export const LOAD_RETENTION = Symbol("LOAD_RETENTION");

function paceOf(fallback: number) {
  return z.number().int().positive().default(fallback);
}

const testTimingsSchema = z.object({
  sampleMs: paceOf(DEFAULT_LOAD_TIMINGS.sampleMs),
  flushMs: paceOf(DEFAULT_LOAD_TIMINGS.flushMs),
  uploadMs: paceOf(DEFAULT_LOAD_TIMINGS.uploadMs),
  dockerRetryMs: paceOf(DEFAULT_LOAD_TIMINGS.dockerRetryMs),
  cwdTtlMs: paceOf(DEFAULT_LOAD_TIMINGS.cwdTtlMs),
});

export function loadTimingsOf(json: string | null): LoadTimings {
  return json === null
    ? DEFAULT_LOAD_TIMINGS
    : testTimingsSchema.parse(JSON.parse(json));
}
