export interface FlowStopTimings {
  clearWaitMs: number;
  putAwayWaitMs: number;
  shutdownWaitMs: number;
}

export const DEFAULT_FLOW_STOP_TIMINGS: FlowStopTimings = {
  clearWaitMs: 15_000,
  putAwayWaitMs: 120_000,
  shutdownWaitMs: 2000,
};

export const FLOW_STOP_TIMINGS = Symbol("FLOW_STOP_TIMINGS");
