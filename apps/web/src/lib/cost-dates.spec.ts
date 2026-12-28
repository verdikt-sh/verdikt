import { afterEach, describe, expect, it, vi } from "vitest";

import {
  addMonths,
  barPeriod,
  barText,
  calendarOf,
  choiceOf,
  currentTitle,
  dateOf,
  everyBar,
  movedPeriod,
  periodOf,
  periodText,
  previousTitle,
  rangeOf,
  typedDay,
} from "~/lib/cost-dates";

const TODAY = "2026-12-26";

function at(day: string): string {
  return dateOf(day).toISOString();
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a period", () => {
  it("covers whole days, its last one included", () => {
    expect(rangeOf(periodOf({ date: "7d" }, TODAY))).toEqual({
      from: at("2026-12-20"),
      to: at("2026-12-27"),
    });
  });

  it("starts and ends at midnight where the user is, over a clock change", () => {
    vi.stubEnv("TZ", "Europe/Paris");
    expect(rangeOf({ first: "2026-10-25", last: "2026-10-25" })).toEqual({
      from: "2026-10-24T22:00:00.000Z",
      to: "2026-10-25T23:00:00.000Z",
    });
  });

  it("has no start for all time, so nothing to compare with", () => {
    const all = periodOf({ date: "all" }, TODAY);
    expect(rangeOf(all).from).toBeNull();
    expect(movedPeriod(all, -1)).toBeNull();
    expect(
      previousTitle({ date: "all" }, { countedSince: null, today: TODAY }),
    ).toBeNull();
  });

  it("reads two dates given in the wrong order", () => {
    expect(
      periodOf({ date: "custom", from: "2026-12-10", to: "2026-12-01" }, TODAY),
    ).toEqual({ first: "2026-12-01", last: "2026-12-10" });
  });

  it("takes the name of the choice it equals", () => {
    expect(
      choiceOf({ first: "2026-11-01", last: "2026-11-30" }, TODAY),
    ).toEqual({ date: "last-month" });
  });
});

describe("the period before", () => {
  it("is the month before for a whole month, whatever its length", () => {
    expect(
      movedPeriod({ first: "2026-03-01", last: "2026-03-31" }, -1),
    ).toEqual({ first: "2026-02-01", last: "2026-02-28" });
  });

  it("is the year before for a whole year", () => {
    expect(
      movedPeriod({ first: "2026-01-01", last: "2026-12-31" }, -1),
    ).toEqual({ first: "2025-01-01", last: "2025-12-31" });
  });

  it("has the same number of days for any other period", () => {
    expect(
      movedPeriod({ first: "2026-12-01", last: "2026-12-10" }, -1),
    ).toEqual({ first: "2026-11-21", last: "2026-11-30" });
  });
});

describe("a title", () => {
  it("says that a month is not over", () => {
    const now = { countedSince: null, today: TODAY };
    expect(currentTitle({ date: "this-month" }, now)).toBe("December so far");
    expect(currentTitle({ date: "last-month" }, now)).toBe("November");
  });

  it("says from when a period counted in part is counted", () => {
    const now = { countedSince: "2026-11-26", today: TODAY };
    expect(previousTitle({ date: "this-month" }, now)).toBe(
      "November, from 26 Nov",
    );
    expect(currentTitle({ date: "this-month" }, now)).toBe("December so far");
  });

  it("gives the year only when it is another one", () => {
    expect(periodText({ first: "2025-12-30", last: "2026-01-02" }, TODAY)).toBe(
      "30 Dec 2025 to 2 Jan",
    );
  });
});

describe("the bars", () => {
  it("go on until the end of the period, over the days to come", () => {
    const bars = everyBar(
      [
        { at: at("2026-12-01"), usd: 0 },
        { at: at("2026-12-02"), usd: 3 },
      ],
      { size: "day", to: at("2026-12-05") },
    );
    expect(bars.map(({ usd }) => usd)).toEqual([0, 3, 0, 0]);
    expect(bars.at(-1)?.at).toBe(at("2026-12-04"));
    expect(everyBar([], { size: "day", to: at("2026-12-05") })).toEqual([]);
  });

  it("follow a clock change, where the user is", () => {
    vi.stubEnv("TZ", "Europe/Paris");
    const bars = everyBar([{ at: at("2026-10-24"), usd: 1 }], {
      size: "day",
      to: at("2026-10-27"),
    });
    expect(bars.map((bar) => bar.at)).toEqual([
      at("2026-10-24"),
      at("2026-10-25"),
      at("2026-10-26"),
    ]);
  });

  it("start their weeks on Monday", () => {
    expect(barPeriod(at("2026-12-06"), "week")).toEqual({
      first: "2026-11-30",
      last: "2026-12-06",
    });
    expect(barText(at("2026-11-30"), { size: "week", today: TODAY })).toBe(
      "Week of 30 Nov",
    );
  });
});

describe("a typed day", () => {
  it.each([
    ["1 dec", "2026-12-01"],
    ["1 December 2025", "2025-12-01"],
    ["1/12", "2026-12-01"],
    ["2026-12-01", "2026-12-01"],
  ])("reads %s", (text, day) => {
    expect(typedDay(text, TODAY)).toBe(day);
  });

  it.each(["", "31 feb", "soon", "12 xyz"])("refuses %j", (text) => {
    expect(typedDay(text, TODAY)).toBeNull();
  });
});

it("keeps the last day of a month when the next month is shorter", () => {
  expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
});

it("draws a month from its first Monday, over six weeks", () => {
  const { days } = calendarOf("2026-12-15");
  expect(days).toHaveLength(42);
  expect(days[0]).toBe("2026-11-30");
});
