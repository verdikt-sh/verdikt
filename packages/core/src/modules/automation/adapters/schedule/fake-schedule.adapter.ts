import {
  SCHEDULE_COUNT_LIMIT,
  type ScheduleNextInput,
  type SchedulePort,
  type ScheduleRange,
  type ScheduleRangeInput,
} from "@repo/core/modules/automation/adapters/schedule/schedule.port";
import type { ScheduleProblem } from "@repo/core/modules/automation/domain/automation/schedule.types";

export class FakeScheduleAdapter implements SchedulePort {
  public constructor(
    private readonly times: ReadonlyMap<string, readonly Date[]>,
  ) {}

  public problemOf(cron: string): ScheduleProblem | null {
    return this.times.has(cron)
      ? null
      : { reason: "unreadable", part: null, value: cron };
  }

  public next(cron: string, { after, count }: ScheduleNextInput): Date[] {
    return this.timesOf(cron)
      .filter((time) => time > after)
      .slice(0, count);
  }

  public within(
    cron: string,
    { after, until }: ScheduleRangeInput,
  ): ScheduleRange | null {
    const dates = this.timesOf(cron).filter(
      (time) => time > after && time <= until,
    );
    const [first] = dates;
    return first === undefined
      ? null
      : {
          count: Math.min(dates.length, SCHEDULE_COUNT_LIMIT),
          more: dates.length > SCHEDULE_COUNT_LIMIT,
          first,
          beforeLast: dates.at(-2) ?? null,
          last: dates.at(-1) ?? first,
        };
  }

  private timesOf(cron: string): readonly Date[] {
    return this.times.get(cron) ?? [];
  }
}
