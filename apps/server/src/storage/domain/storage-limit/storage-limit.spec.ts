import { describe, expect, it } from "vitest";

import {
  bytesToFree,
  isDeletionInVain,
  postponed,
  roomToMake,
} from "./storage-limit";

describe("roomToMake", () => {
  it("frees nothing without a limit, or under it", () => {
    const deletable = [{ kind: "documents", bytes: 90 }] as const;

    expect(roomToMake({ maxBytes: null, total: 100, deletable })).toEqual([]);
    expect(roomToMake({ maxBytes: 100, total: 100, deletable })).toEqual([]);
  });

  it("takes the replaced documents first, then the same share of each kind", () => {
    expect(
      roomToMake({
        maxBytes: 100,
        total: 160,
        deletable: [
          { kind: "conversations", bytes: 90 },
          { kind: "documents", bytes: 10 },
          { kind: "replaced-documents", bytes: 10 },
        ],
      }),
    ).toEqual([
      { kind: "replaced-documents", bytes: 10 },
      { kind: "conversations", bytes: 45 },
      { kind: "documents", bytes: 5 },
    ]);
  });

  it("deletes nothing when what is never deleted fills the limit alone", () => {
    const deletable = [{ kind: "frictions", bytes: 3 }] as const;

    expect(roomToMake({ maxBytes: 97, total: 100, deletable })).toEqual([]);
    expect(roomToMake({ maxBytes: 98, total: 100, deletable })).toEqual([
      { kind: "frictions", bytes: 2 },
    ]);
  });
});

describe("isDeletionInVain", () => {
  const deletable = [{ kind: "documents", bytes: 40 }] as const;

  it.each([
    { maxBytes: null, total: 100, inVain: false },
    { maxBytes: 101, total: 100, inVain: false },
    { maxBytes: 61, total: 100, inVain: false },
    { maxBytes: 60, total: 100, inVain: true },
    { maxBytes: 10, total: 100, inVain: true },
  ])("is $inVain for $total under $maxBytes", ({ inVain, ...stored }) => {
    expect(isDeletionInVain({ ...stored, deletable })).toBe(inVain);
  });
});

describe("postponed", () => {
  const AT = new Date("2026-12-10T15:42:00.000Z");
  const IN_A_WEEK = new Date("2026-12-17T15:42:00.000Z");
  const stored = {
    total: 60,
    deletable: [{ kind: "documents", bytes: 30 }],
  } as const;

  it.each([
    { why: "a first limit", from: null, to: 100 },
    { why: "a lower one", from: 50, to: 40 },
    {
      why: "a higher one that deletes where the lower could not",
      from: 20,
      to: 40,
    },
    {
      why: "a higher one that may delete once the rest shrinks",
      from: 20,
      to: 25,
    },
  ])("makes $why wait", ({ from, to }) => {
    const current = { maxBytes: from, revision: 1, pending: null };

    expect(postponed({ current, maxBytes: to, at: AT, stored })).toEqual({
      maxBytes: to,
      effectiveAt: IN_A_WEEK,
    });
  });

  it.each([
    { why: "no limit", from: 20, to: null },
    { why: "a higher one that deletes less", from: 40, to: 50 },
    { why: "a higher one nothing passes", from: 20, to: 60 },
    { why: "the one in force, which undoes one that waits", from: 20, to: 20 },
  ])("applies $why at once", ({ from, to }) => {
    const current = { maxBytes: from, revision: 1, pending: null };

    expect(postponed({ current, maxBytes: to, at: AT, stored })).toBeNull();
  });

  it("frees more under the higher limit it makes wait", () => {
    expect(bytesToFree({ ...stored, maxBytes: 20 })).toBe(0);
    expect(bytesToFree({ ...stored, maxBytes: 40 })).toBe(20);
  });
});
