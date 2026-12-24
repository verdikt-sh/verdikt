export interface LastReplyTimings {
  everyMs: number;
  withinMs: number;
}

export const DEFAULT_LAST_REPLY_TIMINGS: LastReplyTimings = {
  everyMs: 100,
  withinMs: 5000,
};

export const LAST_REPLY_TIMINGS = Symbol("LAST_REPLY_TIMINGS");
