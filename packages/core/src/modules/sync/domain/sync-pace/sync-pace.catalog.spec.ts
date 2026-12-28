import {
  atLeast,
  backoffMs,
  SLOWLY,
  SOON,
} from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";
import { describe, expect, it } from "vitest";

const EVEN = 0.5;

describe("the pace of the retries", () => {
  it("doubles the wait at each try, up to its ceiling and never past it", () => {
    const waits = [1, 2, 3, 7, 40, 5_000].map((attempts) =>
      backoffMs(SOON, { attempts, random: EVEN }),
    );

    expect(waits).toEqual([5_000, 10_000, 20_000, 300_000, 300_000, 300_000]);
    expect(backoffMs(SLOWLY, { attempts: 40, random: EVEN })).toBe(1_800_000);
  });

  it("spreads the waits of several devices by a fifth on each side", () => {
    expect(backoffMs(SOON, { attempts: 1, random: 0 })).toBe(4_000);
    expect(backoffMs(SOON, { attempts: 1, random: 1 })).toBe(6_000);
  });

  it("waits as long as a busy server asks, two minutes at most", () => {
    expect(atLeast(5_000, null)).toBe(5_000);
    expect(atLeast(5_000, 1_000)).toBe(5_000);
    expect(atLeast(5_000, 30_000)).toBe(30_000);
    expect(atLeast(5_000, 3_600_000)).toBe(120_000);
  });
});
