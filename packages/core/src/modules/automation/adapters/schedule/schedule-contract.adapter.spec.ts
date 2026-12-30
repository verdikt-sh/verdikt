import { CronerScheduleAdapter } from "@repo/core/modules/automation/adapters/schedule/croner-schedule.adapter";
import { FakeScheduleAdapter } from "@repo/core/modules/automation/adapters/schedule/fake-schedule.adapter";
import {
  SCHEDULE_COUNT_LIMIT,
  type SchedulePort,
} from "@repo/core/modules/automation/adapters/schedule/schedule.port";
import { describe, expect, it } from "vitest";

const DAILY = "0 8 * * *";
const MINUTE_MS = 60_000;

function at(text: string): Date {
  return new Date(text);
}

function day(index: number): Date {
  return new Date(Date.UTC(2027, 0, 1 + index, 8));
}

function fake(): SchedulePort {
  return new FakeScheduleAdapter(
    new Map([
      [DAILY, Array.from({ length: 30 }, (_value, index) => day(index))],
      [
        "* * * * *",
        Array.from(
          { length: 3000 },
          (_value, index) =>
            new Date(at("2027-01-01T00:00Z").getTime() + index * MINUTE_MS),
        ),
      ],
    ]),
  );
}

describe.each([
  ["CronerScheduleAdapter", () => new CronerScheduleAdapter()],
  ["FakeScheduleAdapter", fake],
] as const)("%s", (_name, create) => {
  const timeZone = "UTC";

  it("gives the next times, strictly after the one asked", () => {
    expect(create().next(DAILY, { after: day(2), count: 3, timeZone })).toEqual(
      [day(3), day(4), day(5)],
    );
  });

  it("gives the times of a range, without its start and with its end", () => {
    expect(
      create().within(DAILY, { after: day(2), until: day(5), timeZone }),
    ).toEqual({
      count: 3,
      more: false,
      first: day(3),
      beforeLast: day(4),
      last: day(5),
    });
  });

  it("gives no time before a range of one, and nothing for an empty range", () => {
    const schedule = create();

    expect(
      schedule.within(DAILY, { after: day(2), until: day(3), timeZone }),
    ).toMatchObject({ count: 1, beforeLast: null, first: day(3) });
    expect(
      schedule.within(DAILY, {
        after: day(2),
        until: at("2027-01-04T07:59:59.999Z"),
        timeZone,
      }),
    ).toBeNull();
    expect(
      schedule.within(DAILY, { after: day(5), until: day(2), timeZone }),
    ).toBeNull();
  });

  it("stops counting a very long range and still gives its two last times", () => {
    expect(
      create().within("* * * * *", {
        after: at("2027-01-01T00:00Z"),
        until: at("2027-01-02T00:00Z"),
        timeZone,
      }),
    ).toEqual({
      count: SCHEDULE_COUNT_LIMIT,
      more: true,
      first: at("2027-01-01T00:01Z"),
      beforeLast: at("2027-01-01T23:59Z"),
      last: at("2027-01-02T00:00Z"),
    });
  });

  it("gives no time later than the end of a very long range, even within its last second", () => {
    expect(
      create().within("* * * * *", {
        after: at("2027-01-01T00:00Z"),
        until: at("2027-01-01T23:59:59.500Z"),
        timeZone,
      }),
    ).toEqual({
      count: SCHEDULE_COUNT_LIMIT,
      more: true,
      first: at("2027-01-01T00:01Z"),
      beforeLast: at("2027-01-01T23:58Z"),
      last: at("2027-01-01T23:59Z"),
    });
  });

  it("finds no problem in a schedule it can follow, and one in what it cannot read", () => {
    const schedule = create();

    expect(schedule.problemOf(DAILY)).toBeNull();
    expect(schedule.problemOf("noon")).not.toBeNull();
  });
});

describe("CronerScheduleAdapter, on cron itself", () => {
  const schedule = new CronerScheduleAdapter();
  const next = (
    cron: string,
    { after, zone, count = 2 }: { after: string; zone: string; count?: number },
  ) =>
    schedule
      .next(cron, { after: at(after), count, timeZone: zone })
      .map((date) => date.toISOString().slice(0, 16));

  it("runs an hour that does not exist once, an hour later", () => {
    expect(
      next("30 2 * * *", { after: "2027-03-27T12:00Z", zone: "Europe/Paris" }),
    ).toEqual(["2027-03-28T01:00", "2027-03-29T00:30"]);
    expect(
      next("30 2 * * *", {
        after: "2027-03-13T12:00Z",
        zone: "America/New_York",
      }),
    ).toEqual(["2027-03-14T07:00", "2027-03-15T06:30"]);
  });

  it("runs an hour that comes twice once, the first time", () => {
    expect(
      next("30 2 * * *", { after: "2027-10-30T12:00Z", zone: "Europe/Paris" }),
    ).toEqual(["2027-10-31T00:30", "2027-11-01T01:30"]);
    expect(
      next("30 1 * * *", {
        after: "2027-11-06T12:00Z",
        zone: "America/New_York",
      }),
    ).toEqual(["2027-11-07T05:30", "2027-11-08T06:30"]);
    expect(
      schedule.within("30 2 * * *", {
        after: at("2027-10-30T12:00Z"),
        until: at("2027-10-31T12:00Z"),
        timeZone: "Europe/Paris",
      }),
    ).toMatchObject({ count: 1, last: at("2027-10-31T00:30Z") });
  });

  it("runs on the day of the month or the day of the week when both are given", () => {
    expect(
      next("0 9 1 * 1", {
        after: "2027-01-20T12:00Z",
        zone: "Europe/Paris",
        count: 4,
      }),
    ).toEqual([
      "2027-01-25T08:00",
      "2027-02-01T08:00",
      "2027-02-08T08:00",
      "2027-02-15T08:00",
    ]);
    expect(
      next("0 9 2 * 1", {
        after: "2027-01-26T12:00Z",
        zone: "Europe/Paris",
        count: 3,
      }),
    ).toEqual(["2027-02-01T08:00", "2027-02-02T08:00", "2027-02-08T08:00"]);
  });

  it.each([
    ["@daily", "nickname", null, "@daily"],
    ["0 0 * * * *", "fields", null, "0 0 * * * *"],
    ["* * * *", "fields", null, "* * * *"],
    ["", "fields", null, ""],
    ["61 * * * *", "out-of-range", "minute", "61"],
    ["*/99 * * * *", "out-of-range", "minute", "*/99"],
    ["*/0 * * * *", "out-of-range", "minute", "*/0"],
    ["0 24 * * *", "out-of-range", "hour", "24"],
    ["0 9 0 * *", "out-of-range", "day-of-month", "0"],
    ["0 9 L * *", "unreadable", "day-of-month", "L"],
    ["0 9 ? * *", "unreadable", "day-of-month", "?"],
    ["0 9 * 13 *", "out-of-range", "month", "13"],
    ["0 9 * * lundi", "unreadable", "day-of-week", "lundi"],
    ["0 9 * * 1#2", "unreadable", "day-of-week", "1#2"],
    ["0 9 * * 8", "out-of-range", "day-of-week", "8"],
    ["0 9 * * 5-1", "out-of-range", "day-of-week", "5-1"],
    ["1,,2 * * * *", "unreadable", "minute", "1,,2"],
    ["0 0 30 2 *", "never", null, "0 0 30 2 *"],
  ])("refuses %s", (cron, ...[reason, part, value]) => {
    expect(schedule.problemOf(cron)).toEqual({ reason, part, value });
  });

  it.each([
    "*/15 * * * *",
    "0 9 * JAN MON-FRI",
    "0 9 * * 7",
    "0 0 29 2 *",
    " 0  9 * * * ",
    "0,30 9-17/2 1,15 * *",
  ])("follows %s", (cron) => {
    expect(schedule.problemOf(cron)).toBeNull();
  });
});
