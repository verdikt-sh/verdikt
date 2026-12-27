import { cutOnWord, onOneLine } from "@repo/core/libs/text/short-text";
import { describe, expect, it } from "vitest";

describe("onOneLine", () => {
  it("turns every run of blanks into one space", () => {
    expect(onOneLine("  one\n\ttwo  three ")).toBe("one two three");
  });
});

describe("cutOnWord", () => {
  it("keeps a text that fits", () => {
    expect(cutOnWord("one two", 7)).toBe("one two");
  });

  it("cuts on a word, and never in the middle of a character", () => {
    expect(cutOnWord("one two three", 10)).toBe("one two…");
    expect(cutOnWord(`${"a".repeat(59)}\u{1F600}b`, 61)).toBe(
      `${"a".repeat(59)}…`,
    );
  });
});
