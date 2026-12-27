export interface ToolCallerTimings {
  handsBackMs: number;
  callerEndsMs: number;
  pollMs: number;
}

export const DEFAULT_TOOL_CALLER_TIMINGS: ToolCallerTimings = {
  handsBackMs: 90_000,
  callerEndsMs: 3000,
  pollMs: 50,
};

export const TOOL_CALLER_TIMINGS = Symbol("TOOL_CALLER_TIMINGS");
