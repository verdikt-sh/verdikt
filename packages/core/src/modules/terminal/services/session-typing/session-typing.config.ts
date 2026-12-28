export interface SessionTypingTimings {
  readyWithinMs: number;
  lookEveryMs: number;
}

export const SESSION_TYPING_TIMINGS = Symbol("SESSION_TYPING_TIMINGS");

export const DEFAULT_SESSION_TYPING_TIMINGS: SessionTypingTimings = {
  readyWithinMs: 20_000,
  lookEveryMs: 250,
};
