import { describe, expect, it } from "vitest";

import { usesPerDay } from "./period-days";

const NOW = new Date("2026-12-10T15:42:00.000Z");

describe("usesPerDay", () => {
  it("gives every UTC day of the period, today last, the days without any use at zero", () => {
    expect(
      usesPerDay({ days: 7, now: NOW }, [
        { day: "2026-12-05", uses: 4 },
        { day: "2026-12-10", uses: 2 },
      ]),
    ).toEqual([
      { day: "2026-12-04", uses: 0 },
      { day: "2026-12-05", uses: 4 },
      { day: "2026-12-06", uses: 0 },
      { day: "2026-12-07", uses: 0 },
      { day: "2026-12-08", uses: 0 },
      { day: "2026-12-09", uses: 0 },
      { day: "2026-12-10", uses: 2 },
    ]);
  });

  it.each([30, 90])("gives a period of %s days a bar a day", (days) => {
    expect(usesPerDay({ days, now: NOW }, [])).toHaveLength(days);
  });

  it("adds the days of a year up by week, the last one ending today", () => {
    const bars = usesPerDay({ days: 365, now: NOW }, [
      { day: "2025-12-11", uses: 1 },
      { day: "2025-12-12", uses: 2 },
      { day: "2026-12-03", uses: 4 },
      { day: "2026-12-04", uses: 8 },
      { day: "2026-12-10", uses: 16 },
    ]);

    expect(bars).toHaveLength(53);
    expect(bars.slice(0, 2)).toEqual([
      { day: "2025-12-11", uses: 1 },
      { day: "2025-12-12", uses: 2 },
    ]);
    expect(bars.slice(-2)).toEqual([
      { day: "2026-11-27", uses: 4 },
      { day: "2026-12-04", uses: 24 },
    ]);
  });
});
