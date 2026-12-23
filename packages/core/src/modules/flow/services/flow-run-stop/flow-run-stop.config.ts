export interface FlowStopTimings {
  archiveWaitMs: number;
  shutdownWaitMs: number;
}

export const DEFAULT_FLOW_STOP_TIMINGS: FlowStopTimings = {
  archiveWaitMs: 15_000,
  shutdownWaitMs: 2000,
};

export const FLOW_STOP_TIMINGS = Symbol("FLOW_STOP_TIMINGS");
