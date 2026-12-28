import { describe, expect, it } from "vitest";

import type { AnchorUnit } from "./quote-anchor.js";
import { sourceLineOf } from "./source-line.js";

const SOURCE = [
  "# Title",
  "",
  "We limit every token",
  "to **100 requests** per minute.",
  "",
  ...Array.from({ length: 10 }, (_, index) => `- item ${index + 1}`),
  "",
  "| A | B |",
  "| --- | --- |",
  "| x | counted |",
];

function unit(lines: AnchorUnit["lines"], text = ""): AnchorUnit {
  return { kind: "block", text, lines };
}

describe("sourceLineOf", () => {
  it("finds the line and columns of the quote inside the unit", () => {
    expect(
      sourceLineOf({
        lines: SOURCE,
        unit: unit([2, 4]),
        exact: "per minute",
        start: 0,
      }),
    ).toEqual({ line: 4, columns: [20, 30] });
  });

  it("falls back to the first line when the quote is not written as shown", () => {
    expect(
      sourceLineOf({
        lines: SOURCE,
        unit: unit([2, 4]),
        exact: "requests per",
        start: 0,
      }),
    ).toEqual({ line: 3, columns: null });
  });

  it("falls back to the first line for a quote over several lines", () => {
    expect(
      sourceLineOf({
        lines: SOURCE,
        unit: unit([2, 4]),
        exact: "token to",
        start: 0,
      }),
    ).toEqual({ line: 3, columns: null });
  });

  it("finds the tenth item of a list", () => {
    expect(
      sourceLineOf({
        lines: SOURCE,
        unit: unit([14, 15]),
        exact: "item 10",
        start: 0,
      }),
    ).toEqual({ line: 15, columns: [2, 9] });
  });

  it("finds a cell on the line of its row", () => {
    expect(
      sourceLineOf({
        lines: SOURCE,
        unit: unit([18, 19]),
        exact: "counted",
        start: 0,
      }),
    ).toEqual({ line: 19, columns: [6, 13] });
  });

  it("takes the occurrence of the same rank as the placement", () => {
    expect(
      sourceLineOf({
        lines: ["The **cat** saw the cat."],
        unit: unit([0, 1], "The cat saw the cat."),
        exact: "cat",
        start: 16,
      }),
    ).toEqual({ line: 1, columns: [20, 23] });
  });

  it("takes the rank across the lines of the unit", () => {
    expect(
      sourceLineOf({
        lines: ["a cat", "and a cat"],
        unit: unit([0, 2], "a cat and a cat"),
        exact: "cat",
        start: 12,
      }),
    ).toEqual({ line: 2, columns: [6, 9] });
  });

  it("takes the first occurrence when the source writes the quote more often", () => {
    expect(
      sourceLineOf({
        lines: ["a [cat](cat.md) and a cat"],
        unit: unit([0, 1], "a cat and a cat"),
        exact: "cat",
        start: 12,
      }),
    ).toEqual({ line: 1, columns: [3, 6] });
  });

  it("leaves the columns out when the line does not hold the quote", () => {
    expect(
      sourceLineOf({
        lines: ["a **big** cat"],
        unit: unit([0, 1], "a big cat"),
        exact: "big cat",
        start: 2,
      }),
    ).toEqual({ line: 1, columns: null });
  });

  it("takes the first occurrence when the placement matches none shown", () => {
    expect(
      sourceLineOf({
        lines: ["a cat", "and a cat"],
        unit: unit([0, 2], "a cat and a cat"),
        exact: "cat",
        start: 7,
      }),
    ).toEqual({ line: 1, columns: [2, 5] });
  });

  it("falls back to the first line of the unit for an empty quote", () => {
    expect(
      sourceLineOf({
        lines: SOURCE,
        unit: unit([2, 4], "anything"),
        exact: "",
        start: 0,
      }),
    ).toEqual({ line: 3, columns: null });
  });
});
