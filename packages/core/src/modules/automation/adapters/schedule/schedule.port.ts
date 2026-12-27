import type { ScheduleProblem } from "@repo/core/modules/automation/domain/automation/schedule.types";

export const SCHEDULE_PORT = Symbol("SCHEDULE_PORT");

export const SCHEDULE_COUNT_LIMIT = 1000;

export interface ScheduleNextInput {
  after: Date;
  count: number;
  timeZone: string;
}

export interface ScheduleRangeInput {
  after: Date;
  until: Date;
  timeZone: string;
}

export interface ScheduleRange {
  count: number;
  more: boolean;
  first: Date;
  beforeLast: Date | null;
  last: Date;
}

export interface SchedulePort {
  problemOf(cron: string): ScheduleProblem | null;
  next(cron: string, input: ScheduleNextInput): Date[];
  within(cron: string, input: ScheduleRangeInput): ScheduleRange | null;
}
