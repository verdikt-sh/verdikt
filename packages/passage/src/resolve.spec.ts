import { describe, expect, it } from "vitest";

import type { QuoteAnchor } from "./quote-anchor.js";
import { resolveAnchors } from "./resolve.js";

const UNITS = [
  ["The window is short.", "Every token is counted."],
  ["The window is long.", "🚦 stop"],
];

function anchor(
  exact: string,
  context: Partial<Pick<QuoteAnchor, "prefix" | "suffix">> = {},
): QuoteAnchor {
  return { unit: "block", exact, prefix: null, suffix: null, ...context };
}

function resolved(anchors: QuoteAnchor[], units = UNITS) {
  return resolveAnchors({ units, anchors });
}

describe("resolveAnchors", () => {
  it("places a single occurrence whatever its context", () => {
    expect(
      resolved([anchor("counted", { prefix: "wrong", suffix: "wrong" })]),
    ).toEqual([{ block: 0, unit: 1, start: 15, end: 22 }]);
  });

  it("gives null for a quote that is gone or empty", () => {
    expect(resolved([anchor("gone"), anchor("")])).toEqual([null, null]);
  });

  it("parts two occurrences by their context", () => {
    expect(
      resolved([
        anchor("The window is ", { suffix: "long" }),
        anchor("The window is ", { prefix: "" }),
      ]),
    ).toEqual([{ block: 1, unit: 0, start: 0, end: 14 }, null]);
  });

  it("gives null for two occurrences without any context", () => {
    expect(resolved([anchor("The window")])).toEqual([null]);
  });

  it("gives null when the context fits both occurrences", () => {
    expect(
      resolved([anchor("window", { prefix: "The ", suffix: " is" })]),
    ).toEqual([null]);
  });

  it("compares only the sides that are not null", () => {
    expect(
      resolved([
        anchor("window", { prefix: "The " }),
        anchor("is", { prefix: null, suffix: " long" }),
      ]),
    ).toEqual([null, { block: 1, unit: 0, start: 11, end: 13 }]);
  });

  it("counts overlapping occurrences", () => {
    expect(
      resolved(
        [anchor("aa"), anchor("aa", { prefix: "a", suffix: "a" })],
        [["aaaa"]],
      ),
    ).toEqual([null, { block: 0, unit: 0, start: 1, end: 3 }]);
  });

  it("places a quote of one emoji over two UTF-16 units", () => {
    expect(resolved([anchor("🚦")])).toEqual([
      { block: 1, unit: 1, start: 0, end: 2 },
    ]);
  });
});
