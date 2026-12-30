import {
  SCHEDULE_COUNT_LIMIT,
  type ScheduleNextInput,
  type SchedulePort,
  type ScheduleRange,
  type ScheduleRangeInput,
} from "@repo/core/modules/automation/adapters/schedule/schedule.port";
import {
  SCHEDULE_PARTS,
  type SchedulePart,
  type ScheduleProblem,
} from "@repo/core/modules/automation/domain/automation/schedule.types";
import { Cron } from "croner";

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
const DAYS = "sun|mon|tue|wed|thu|fri|sat";

const WRITTEN: Readonly<Record<SchedulePart, RegExp>> = {
  minute: writtenWith("\\d+"),
  hour: writtenWith("\\d+"),
  "day-of-month": writtenWith("\\d+"),
  month: writtenWith(`\\d+|${MONTHS}`),
  "day-of-week": writtenWith(`\\d+|${DAYS}`),
};

const SECOND_MS = 1000;

function writtenWith(value: string): RegExp {
  const one = `(?:\\*|(?:${value})(?:-(?:${value}))?)(?:/\\d+)?`;
  return new RegExp(`^${one}(?:,${one})*$`, "iu");
}

function cronOf(pattern: string, timeZone: string): Cron {
  return new Cron(pattern, {
    mode: "5-part",
    paused: true,
    timezone: timeZone,
  });
}

function fieldsOf(cron: string): string[] {
  return cron.trim().split(/\s+/u);
}

export class CronerScheduleAdapter implements SchedulePort {
  public problemOf(cron: string): ScheduleProblem | null {
    const value = cron.trim();
    if (value.startsWith("@")) {
      return { reason: "nickname", part: null, value };
    }
    const fields = fieldsOf(value);
    if (fields.length !== SCHEDULE_PARTS.length) {
      return { reason: "fields", part: null, value };
    }
    for (const [index, part] of SCHEDULE_PARTS.entries()) {
      const problem = this.problemIn(part, {
        index,
        field: fields[index] ?? "",
      });
      if (problem !== null) {
        return problem;
      }
    }
    return cronOf(value, "UTC").nextRun() === null
      ? { reason: "never", part: null, value }
      : null;
  }

  public next(
    cron: string,
    { after, count, timeZone }: ScheduleNextInput,
  ): Date[] {
    return cronOf(cron, timeZone).nextRuns(count, after);
  }

  public within(
    cron: string,
    { after, until, timeZone }: ScheduleRangeInput,
  ): ScheduleRange | null {
    const schedule = cronOf(cron, timeZone);
    const dates: Date[] = [];
    let date = schedule.nextRun(after);
    while (
      date !== null &&
      date <= until &&
      dates.length < SCHEDULE_COUNT_LIMIT
    ) {
      dates.push(date);
      date = schedule.nextRun(date);
    }
    const [first] = dates;
    if (first === undefined) {
      return null;
    }
    const more = date !== null && date <= until;
    const [last, beforeLast] = more
      ? schedule
          .previousRuns(3, new Date(until.getTime() + SECOND_MS))
          .filter((time) => time <= until)
      : [dates.at(-1), dates.at(-2)];
    return {
      count: dates.length,
      more,
      first,
      beforeLast: beforeLast ?? null,
      last: last ?? first,
    };
  }

  private problemIn(
    part: SchedulePart,
    { index, field }: { index: number; field: string },
  ): ScheduleProblem | null {
    if (!WRITTEN[part].test(field)) {
      return { reason: "unreadable", part, value: field };
    }
    try {
      cronOf(
        SCHEDULE_PARTS.map((_part, at) => (at === index ? field : "*")).join(
          " ",
        ),
        "UTC",
      );
      return null;
    } catch {
      return { reason: "out-of-range", part, value: field };
    }
  }
}
