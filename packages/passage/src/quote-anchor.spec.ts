import { describe, expect, it } from "vitest";

import { contextOf, occurrencesOf } from "./quote-anchor.js";

describe("occurrencesOf", () => {
  it("finds every start, overlapping ones too", () => {
    expect(occurrencesOf({ text: "aaaa", exact: "aa" })).toEqual([0, 1, 2]);
  });

  it("finds nothing for an absent or empty quote", () => {
    expect(occurrencesOf({ text: "abc", exact: "x" })).toEqual([]);
    expect(occurrencesOf({ text: "abc", exact: "" })).toEqual([]);
  });

  it("counts an emoji as two UTF-16 units", () => {
    expect(occurrencesOf({ text: "a 🚦 b 🚦", exact: "🚦" })).toEqual([2, 7]);
  });
});

describe("contextOf", () => {
  it("takes up to 32 UTF-16 units on each side", () => {
    const text = `${"a".repeat(40)}QUOTE${"b".repeat(40)}`;
    expect(contextOf({ text, start: 40, end: 45 })).toEqual({
      prefix: "a".repeat(32),
      suffix: "b".repeat(32),
    });
  });

  it("gives an empty side at the edge of the unit", () => {
    expect(contextOf({ text: "QUOTE then", start: 0, end: 5 })).toEqual({
      prefix: "",
      suffix: " then",
    });
    expect(contextOf({ text: "QUOTE", start: 0, end: 5 })).toEqual({
      prefix: "",
      suffix: "",
    });
  });

  it("shortens a side by one unit rather than cut a surrogate pair", () => {
    const text = `🚦${"a".repeat(31)}QUOTE${"b".repeat(31)}🚦`;
    expect(contextOf({ text, start: 33, end: 38 })).toEqual({
      prefix: "a".repeat(31),
      suffix: "b".repeat(31),
    });
  });
});
