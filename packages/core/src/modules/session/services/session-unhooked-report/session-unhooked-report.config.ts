export interface UnhookedReportTimings {
  everyMs: number;
}

export const DEFAULT_UNHOOKED_REPORT_TIMINGS: UnhookedReportTimings = {
  everyMs: 500,
};

export const UNHOOKED_REPORT_TIMINGS = Symbol("UNHOOKED_REPORT_TIMINGS");
