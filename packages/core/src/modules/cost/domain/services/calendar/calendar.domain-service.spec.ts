import {
  type BucketKind,
  CalendarDomainService,
} from "@repo/core/modules/cost/domain/services/calendar/calendar.domain-service";
import { describe, expect, it } from "vitest";

const PARIS = "Europe/Paris";
const KOLKATA = "Asia/Kolkata";
const calendar = new CalendarDomainService();

function bucket(at: string, kind: BucketKind): [string, string] {
  const { key, at: start } = calendar.bucketOf(Date.parse(at), kind);
  return [key, new Date(start).toISOString()];
}

describe("CalendarDomainService", () => {
  it("starts a day at midnight where the reader is", () => {
    expect(
      bucket("2026-12-09T23:30:00.000Z", { size: "day", timeZone: PARIS }),
    ).toEqual(["2026-12-10", "2026-12-09T23:00:00.000Z"]);
    expect(
      bucket("2026-12-09T18:15:00.000Z", { size: "day", timeZone: KOLKATA }),
    ).toEqual(["2026-12-09", "2026-12-08T18:30:00.000Z"]);
  });

  it("starts a week on Monday, across two months", () => {
    expect(
      bucket("2026-12-06T22:59:00.000Z", { size: "week", timeZone: PARIS })[0],
    ).toBe("2026-11-30");
    expect(
      bucket("2026-12-06T23:00:00.000Z", { size: "week", timeZone: PARIS })[0],
    ).toBe("2026-12-07");
  });

  it("starts a month on its first day, in the offset of that day", () => {
    expect(
      bucket("2026-10-28T10:00:00.000Z", { size: "month", timeZone: PARIS }),
    ).toEqual(["2026-10-01", "2026-09-30T22:00:00.000Z"]);
  });

  it("lists each day once when the clocks change", () => {
    const days = calendar.between(
      {
        from: Date.parse("2026-10-23T22:00:00.000Z"),
        to: Date.parse("2026-10-27T23:00:00.000Z"),
      },
      { size: "day", timeZone: PARIS },
    );
    expect(days.map(({ key }) => key)).toEqual([
      "2026-10-24",
      "2026-10-25",
      "2026-10-26",
      "2026-10-27",
    ]);
    expect(
      calendar.between(
        {
          from: Date.parse("2026-10-24T22:00:00.000Z"),
          to: Date.parse("2026-10-25T23:00:00.000Z"),
        },
        { size: "hour", timeZone: PARIS },
      ),
    ).toHaveLength(25);
  });

  it("starts a day at its first minute where midnight does not exist", () => {
    const timeZone = "America/Santiago";
    expect(
      calendar
        .between(
          {
            from: Date.parse("2026-09-05T04:00:00.000Z"),
            to: Date.parse("2026-09-07T03:00:00.000Z"),
          },
          { size: "day", timeZone },
        )
        .map(({ key, at }) => [key, new Date(at).toISOString()]),
    ).toEqual([
      ["2026-09-05", "2026-09-05T04:00:00.000Z"],
      ["2026-09-06", "2026-09-06T04:00:00.000Z"],
    ]);
  });

  it("finds the day of a moment on each side of a change of the clocks", () => {
    expect(
      ["2026-10-24T21:59:59.000Z", "2026-10-24T22:00:00.000Z"].map((at) =>
        calendar.dayOf(Date.parse(at), PARIS),
      ),
    ).toEqual(["2026-10-24", "2026-10-25"]);
    expect(
      ["2026-10-25T22:59:59.000Z", "2026-10-25T23:00:00.000Z"].map((at) =>
        calendar.dayOf(Date.parse(at), PARIS),
      ),
    ).toEqual(["2026-10-25", "2026-10-26"]);
  });

  it("finds the week and the month of a day", () => {
    expect(calendar.startOf("2026-12-06", "week")).toBe("2026-11-30");
    expect(calendar.startOf("2026-12-07", "week")).toBe("2026-12-07");
    expect(calendar.startOf("2026-12-31", "month")).toBe("2026-12-01");
  });

  it("chooses the size of the bars from the length of the period", () => {
    const day = 24 * 60 * 60 * 1000;
    const sizes = [1, 31, 101, 400].map((days) =>
      calendar.sizeOf({ from: 0, to: days * day }),
    );
    expect(sizes).toEqual(["hour", "day", "week", "month"]);
  });
});
