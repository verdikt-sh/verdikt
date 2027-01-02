import { describe, expect, it } from "vitest";

import {
  cronOf,
  isUnknownStart,
  pickOf,
  type Repeat,
  scheduleWords,
  startWords,
  takesTime,
} from "~/lib/schedule";

const PAIRS: readonly [Repeat, string, string][] = [
  ["hour", "0 * * * *", "Every hour"],
  ["day", "30 7 * * *", "Every day at 07:30"],
  ["weekday", "30 7 * * 1-5", "Weekdays at 07:30"],
  ["week", "30 7 * * 1", "Mondays at 07:30"],
  ["month", "30 7 1 * *", "1st of the month at 07:30"],
];

describe("the simple choice and the cron", () => {
  it.each(PAIRS)("%s and %s agree both ways", (repeat, cron) => {
    expect(cronOf({ repeat, at: "07:30" })).toBe(cron);
    expect(pickOf(cron, "07:30")).toEqual({ repeat, at: "07:30" });
  });

  it.each([
    "*/5 * * * *",
    "0 8 * * 3",
    "0 8 1 * 1",
    "0 8 * 2 *",
    "0 24 * * *",
    "60 8 * * *",
    "0 8 * *",
    "",
  ])(
    "reads %j as a custom schedule and keeps the time already chosen",
    (cron) => {
      expect(pickOf(cron, "09:15")).toEqual({ repeat: "custom", at: "09:15" });
    },
  );

  it("reads a cron written with extra spaces", () => {
    expect(pickOf("  5  6 * *   1-5 ", "08:00")).toEqual({
      repeat: "weekday",
      at: "06:05",
    });
  });

  it("writes no cron for a custom schedule, and 08:00 for an empty time", () => {
    expect(cronOf({ repeat: "custom", at: "08:00" })).toBeNull();
    expect(cronOf({ repeat: "day", at: "" })).toBe("0 8 * * *");
  });

  it("asks for a time only where the choice has one", () => {
    expect(takesTime("hour")).toBe(false);
    expect(takesTime("custom")).toBe(false);
    expect(takesTime("week")).toBe(true);
  });
});

describe("the words of a schedule", () => {
  it.each(PAIRS)("%s: %s reads as %s", (_repeat, cron, words) => {
    expect(scheduleWords(cron)).toBe(words);
  });

  it("names the day of a weekly schedule, Sunday written 0 or 7", () => {
    expect(scheduleWords("0 6 * * 5")).toBe("Fridays at 06:00");
    expect(scheduleWords("0 6 * * 0")).toBe("Sundays at 06:00");
    expect(scheduleWords("0 6 * * 7")).toBe("Sundays at 06:00");
  });

  it("names the tool that starts an automation in place of a schedule", () => {
    expect(startWords({ kind: "schedule", cron: "0 6 * * 5" })).toBe(
      "Fridays at 06:00",
    );
    expect(
      startWords({
        kind: "tool",
        tool: { level: "personal", name: "ready-tickets" },
        values: {},
        whose: { kind: "mine" },
        fills: { inputs: {}, launchText: null },
        everyMinutes: 1,
      }),
    ).toBe("ready-tickets");
  });

  it("shows any other cron as it is written", () => {
    expect(scheduleWords("*/5  8-18 * * 1-5")).toBe("*/5 8-18 * * 1-5");
    expect(scheduleWords("0 8 1 * 1")).toBe("0 8 1 * 1");
  });
});

describe("what a later version of Verdikt wrote", () => {
  it("asks for a newer Verdikt rather than showing a date that never comes", () => {
    const starts = { kind: "schedule", cron: "0 0 30 2 *" } as const;
    expect(isUnknownStart(starts)).toBe(true);
    expect(startWords(starts)).toBe("Needs a newer Verdikt");
  });

  it("does not mistake a schedule for it", () => {
    expect(isUnknownStart({ kind: "schedule", cron: "0 0 28 2 *" })).toBe(
      false,
    );
  });
});
