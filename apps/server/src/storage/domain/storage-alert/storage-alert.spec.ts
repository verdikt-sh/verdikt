import { describe, expect, it } from "vitest";

import { fullInDays, movedAlerts, percentOf, runsOut } from "./storage-alert";

const GIGABYTE = 1_000_000_000;

describe("runsOut", () => {
  it.each([
    { bytes: 79, limit: 100, out: false },
    { bytes: 80, limit: 100, out: true },
    { bytes: 100, limit: 100, out: true },
    { bytes: 120, limit: 100, out: true },
    { bytes: 120, limit: null, out: false },
  ])("says $out for $bytes of $limit", ({ bytes, limit, out }) => {
    expect(runsOut({ bytes, limit })).toBe(out);
  });

  it("never says so of a disk whose size nobody knows", () => {
    expect(runsOut({ bytes: 0, limit: 0 })).toBe(false);
  });
});

describe("fullInDays", () => {
  it("counts the days left at the growth of the last month", () => {
    expect(
      fullInDays({
        bytes: 38.4 * GIGABYTE,
        limit: 40 * GIGABYTE,
        perMonth: 12.6 * GIGABYTE,
      }),
    ).toBe(4);
  });

  it("says nothing without history or without growth", () => {
    const measured = { bytes: 90, limit: 100 };

    expect(fullInDays({ ...measured, perMonth: null })).toBeNull();
    expect(fullInDays({ ...measured, perMonth: 0 })).toBeNull();
    expect(fullInDays({ ...measured, perMonth: -10 })).toBeNull();
  });

  it("counts no day once the limit is reached", () => {
    expect(fullInDays({ bytes: 100, limit: 100, perMonth: 10 })).toBe(0);
    expect(fullInDays({ bytes: 120, limit: 100, perMonth: 10 })).toBe(0);
  });
});

describe("percentOf", () => {
  it("rounds down, so an alert never says more than is stored", () => {
    expect(percentOf({ bytes: 999, limit: 1000 })).toBe(99);
  });
});

describe("movedAlerts", () => {
  const conversations = {
    subject: "conversations",
    limit: 100,
    perMonth: null,
    whenFull: "delete",
  } as const;
  const disk = {
    subject: "disk",
    limit: 100,
    perMonth: null,
    whenFull: "stop",
  } as const;

  it("opens the subjects that reach 80% and closes those back under it", () => {
    expect(
      movedAlerts({
        measured: [
          { ...conversations, bytes: 80 },
          { ...disk, bytes: 79 },
        ],
        open: ["disk"],
      }),
    ).toEqual({ opened: ["conversations"], closed: ["disk"] });
  });

  it("keeps what is already open", () => {
    expect(
      movedAlerts({
        measured: [{ ...conversations, bytes: 95 }],
        open: ["conversations"],
      }),
    ).toEqual({ opened: [], closed: [] });
  });

  it("closes a subject whose limit was taken away, or that is not measured any more", () => {
    expect(
      movedAlerts({
        measured: [{ ...conversations, bytes: 95, limit: null }],
        open: ["conversations", "disk"],
      }),
    ).toEqual({ opened: [], closed: ["conversations", "disk"] });
  });
});
