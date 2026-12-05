export interface ReplyFinishTimings {
  quietMs: number;
}

export const DEFAULT_REPLY_FINISH_TIMINGS: ReplyFinishTimings = {
  quietMs: 1500,
};

export const REPLY_FINISH_TIMINGS = Symbol("REPLY_FINISH_TIMINGS");
