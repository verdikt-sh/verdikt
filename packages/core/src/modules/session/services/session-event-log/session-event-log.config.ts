export interface SessionEventLogLimits {
  batch: number;
  waitMs: number;
  buffered: number;
  kept: number;
  ceiling: number;
  trimEvery: number;
}

export const DEFAULT_SESSION_EVENT_LOG_LIMITS: SessionEventLogLimits = {
  batch: 100,
  waitMs: 500,
  buffered: 1000,
  kept: 100_000,
  ceiling: 1_000_000,
  trimEvery: 1000,
};

export const SESSION_EVENT_LOG_LIMITS = Symbol("SESSION_EVENT_LOG_LIMITS");
