import { describe, expect, it } from "vitest";

import {
  firstPolicy,
  isStricter,
  limitsInForce,
  type StorageLimits,
} from "./storage-policy";

const FOREVER: StorageLimits = {
  keep: true,
  maxAgeDays: null,
  afterArchiveDays: null,
  maxBytes: null,
  whenFull: "delete",
};

const NOT_KEPT: StorageLimits = { ...FOREVER, keep: false };

describe("isStricter", () => {
  it.each<[string, StorageLimits, StorageLimits, boolean]>([
    ["the same limits", FOREVER, FOREVER, false],
    ["no longer kept", NOT_KEPT, FOREVER, true],
    ["kept again", { ...FOREVER, maxAgeDays: 1 }, NOT_KEPT, false],
    ["a first age", { ...FOREVER, maxAgeDays: 365 }, FOREVER, true],
    [
      "a longer age",
      { ...FOREVER, maxAgeDays: 90 },
      { ...FOREVER, maxAgeDays: 30 },
      false,
    ],
    ["days after archive", { ...FOREVER, afterArchiveDays: 30 }, FOREVER, true],
    ["a first size", { ...FOREVER, maxBytes: 10 }, FOREVER, true],
    [
      "a size past which it stops",
      { ...FOREVER, maxBytes: 10, whenFull: "stop" },
      FOREVER,
      false,
    ],
    [
      "deleting where it stopped",
      { ...FOREVER, maxBytes: 20 },
      { ...FOREVER, maxBytes: 10, whenFull: "stop" },
      true,
    ],
    [
      "one longer, one shorter",
      { ...FOREVER, maxAgeDays: 90, maxBytes: 5 },
      { ...FOREVER, maxAgeDays: 30, maxBytes: 10 },
      true,
    ],
  ])("tells %s", (...[, next, current, expected]) => {
    expect(isStricter(next, current)).toBe(expected);
  });
});

function waiting(current: StorageLimits, next: StorageLimits) {
  return limitsInForce({
    ...firstPolicy("documents", 0),
    ...current,
    pending: { limits: next, effectiveAt: new Date(0), bytes: 0, count: 0 },
  });
}

describe("limitsInForce", () => {
  it("deletes only what both the current and the waiting limits delete", () => {
    expect(
      waiting(
        { ...FOREVER, maxAgeDays: 30, maxBytes: 10 },
        { ...FOREVER, maxAgeDays: 90, maxBytes: 5 },
      ),
    ).toEqual({ ...FOREVER, maxAgeDays: 90, maxBytes: 10 });
    expect(waiting({ ...FOREVER, afterArchiveDays: 30 }, FOREVER)).toEqual(
      FOREVER,
    );
  });

  it("goes on keeping a kind until the day it is no longer kept", () => {
    const current = { ...FOREVER, maxAgeDays: 30 };
    expect(waiting(current, NOT_KEPT)).toEqual(current);
  });

  it("goes on stopping until the day it deletes", () => {
    const current: StorageLimits = {
      ...FOREVER,
      maxBytes: 10,
      whenFull: "stop",
    };
    expect(waiting(current, { ...FOREVER, maxBytes: 5 })).toEqual(current);
  });
});
