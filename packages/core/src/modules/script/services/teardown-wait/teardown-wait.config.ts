export interface TeardownTimings {
  teardownMs: number;
}

export const DEFAULT_TEARDOWN_TIMINGS: TeardownTimings = {
  teardownMs: 120_000,
};

export const TEARDOWN_TIMINGS = Symbol("TEARDOWN_TIMINGS");
