import { expect, it } from "vitest";

import {
  currentAnchor,
  reportedAnchor,
} from "~/features/reader/lib/reading/current-anchor";

const HEADINGS = [
  { anchor: "plan", top: 44 },
  { anchor: "goals", top: 400 },
  { anchor: "rollout", top: 1200 },
];

function reading(scrollOffset: number, atEnd = false) {
  return { headings: HEADINGS, scrollOffset, atEnd };
}

it("reads the last heading whose top is at most 24 px under the screen's top", () => {
  expect(currentAnchor(reading(380))).toBe("goals");
  expect(currentAnchor(reading(376))).toBe("goals");
  expect(currentAnchor(reading(375))).toBe("plan");
});

it("reads the first heading above all of them and the last one at the end", () => {
  expect(currentAnchor(reading(0))).toBe("plan");
  expect(
    currentAnchor({
      headings: [{ anchor: "late", top: 900 }],
      scrollOffset: 100,
      atEnd: false,
    }),
  ).toBe("late");
  expect(currentAnchor(reading(300, true))).toBe("rollout");
  expect(
    currentAnchor({ headings: [], scrollOffset: 500, atEnd: true }),
  ).toBeNull();
});

it("reads the first heading at the very top, even when the list looks at its end", () => {
  expect(currentAnchor(reading(0, true))).toBe("plan");
});

it("reports no anchor at the very top of the document", () => {
  expect(reportedAnchor(reading(0))).toBeNull();
  expect(reportedAnchor(reading(380))).toBe("goals");
});
