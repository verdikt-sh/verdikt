import { describe, expect, it } from "vitest";

import { bytesPerMonth, latestSizes, storedPerDay } from "./storage-growth";

describe("storedPerDay", () => {
  it("adds up the kinds of each day, the oldest day first", () => {
    expect(
      storedPerDay([
        { day: "2026-12-10", kind: "documents", bytes: 30 },
        { day: "2026-12-09", kind: "conversations", bytes: 10 },
        { day: "2026-12-10", kind: "conversations", bytes: 20 },
        { day: "2026-12-09", kind: "documents", bytes: 5 },
      ]),
    ).toEqual([
      { day: "2026-12-09", bytes: 15 },
      { day: "2026-12-10", bytes: 50 },
    ]);
  });

  it("counts a kind that could not be measured one day at its last size", () => {
    expect(
      storedPerDay([
        { day: "2026-12-08", kind: "conversations", bytes: 10 },
        { day: "2026-12-08", kind: "documents", bytes: 5 },
        { day: "2026-12-10", kind: "documents", bytes: 6 },
      ]),
    ).toEqual([
      { day: "2026-12-08", bytes: 15 },
      { day: "2026-12-10", bytes: 16 },
    ]);
  });
});

describe("latestSizes", () => {
  const NOW = new Date("2026-12-10T15:42:00.000Z");

  it("counts a kind whose measure fails for days at its last size, never at zero", () => {
    const { total, of } = latestSizes(
      [
        { day: "2026-11-11", kind: "documents", bytes: 5 },
        { day: "2026-12-04", kind: "conversations", bytes: 10 },
        { day: "2026-12-10", kind: "load", bytes: 6 },
      ],
      NOW,
    );

    expect(total).toBe(21);
    expect(of("conversations")?.bytes).toBe(10);
    expect(of("comments")).toBeNull();
  });

  it("forgets a size older than a month", () => {
    expect(
      latestSizes([{ day: "2026-11-10", kind: "documents", bytes: 5 }], NOW),
    ).toMatchObject({ isMeasured: false, total: 0 });
  });
});

describe("bytesPerMonth", () => {
  it("is the slope of the days, a missing one included, over thirty days", () => {
    expect(
      bytesPerMonth([
        { day: "2026-12-01", bytes: 100 },
        { day: "2026-12-02", bytes: 110 },
        { day: "2026-12-05", bytes: 140 },
      ]),
    ).toBe(300);
  });

  it("is negative when less is kept", () => {
    expect(
      bytesPerMonth([
        { day: "2026-11-30", bytes: 100 },
        { day: "2026-12-01", bytes: 90 },
      ]),
    ).toBe(-300);
  });

  it("looks no further back than the last thirty days", () => {
    expect(
      bytesPerMonth([
        { day: "2026-11-10", bytes: 9_000 },
        { day: "2026-11-11", bytes: 100 },
        { day: "2026-12-10", bytes: 100 },
      ]),
    ).toBe(0);
  });

  it("is unknown until two days are measured", () => {
    expect(bytesPerMonth([])).toBeNull();
    expect(bytesPerMonth([{ day: "2026-12-10", bytes: 10 }])).toBeNull();
  });
});
