import { describe, expect, it } from "vitest";

import { periodStart } from "./period-start";

const NOW = new Date("2026-12-10T15:42:00.000Z");

describe("periodStart", () => {
  it.each([
    [7, "2026-12-04T00:00:00.000Z"],
    [30, "2026-11-11T00:00:00.000Z"],
    [90, "2026-09-12T00:00:00.000Z"],
    [365, "2025-12-11T00:00:00.000Z"],
  ])(
    "starts a period of %s days at the UTC midnight that makes today its last day",
    (days, start) => {
      expect(periodStart({ days, now: NOW })).toEqual(new Date(start));
    },
  );
});
