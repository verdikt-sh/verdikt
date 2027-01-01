import { expect, it } from "vitest";

import { curveLabels } from "~/features/insights/lib/curve";

const DAY_MS = 86_400_000;

function daysFrom(first: string, count: number): { day: string }[] {
  return Array.from({ length: count }, (_, index) => ({
    day: new Date(Date.parse(first) + index * DAY_MS)
      .toISOString()
      .slice(0, 10),
  }));
}

function textsOf(days: { day: string }[], today: string): string[] {
  return curveLabels(days, today).map(({ text }) => text);
}

it("names the months of a long curve, and today at its end", () => {
  expect(textsOf(daysFrom("2026-10-01", 91), "2026-12-30")).toEqual([
    "Oct",
    "Nov",
    "Dec",
    "Today",
  ]);
});

it("names the days of a short curve, and its last one when it is not today", () => {
  const texts = textsOf(daysFrom("2026-12-01", 8), "2026-12-30");

  expect(texts[0]).toBe("1 Dec");
  expect(texts.at(-1)).toBe("8 Dec");
});

it("keeps labels apart and in the plot", () => {
  const labels = curveLabels(daysFrom("2025-12-28", 366), "2026-12-28");
  const places = labels.map(({ x }) => x);

  expect(labels.length).toBeLessThanOrEqual(6);
  expect(
    places.slice(1).every((x, index) => x - (places[index] ?? 0) >= 12),
  ).toBe(true);
  expect(places.at(-1)).toBe(100);
});

it("labels nothing without two days", () => {
  expect(curveLabels([], "2026-12-30")).toEqual([]);
  expect(curveLabels([{ day: "2026-12-30" }], "2026-12-30")).toEqual([]);
});
