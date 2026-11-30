import { expect, it } from "vitest";

import { sgrWheel } from "~/features/terminal/lib/sgr-wheel";

const CELL = 20;
const ROWS = 10;
const AT = { col: 3, row: 7 };
const UP = "\u001B[<64;3;7M";
const DOWN = "\u001B[<65;3;7M";
const PIXELS = 0;
const LINES = 1;
const PAGES = 2;

function wheel() {
  return sgrWheel({ cellHeight: () => CELL, rows: () => ROWS });
}

it("sends one report per cell height of pixels, keeping the rest for the next event", () => {
  const reports = wheel();

  expect(reports({ deltaY: 45, deltaMode: PIXELS }, AT)).toBe(DOWN.repeat(2));
  expect(reports({ deltaY: 10, deltaMode: PIXELS }, AT)).toBe("");
  expect(reports({ deltaY: 5, deltaMode: PIXELS }, AT)).toBe(DOWN);
});

it("adds up the small steps of a trackpad until they make a line", () => {
  const reports = wheel();
  const sent = Array.from({ length: 10 }, () =>
    reports({ deltaY: -4, deltaMode: PIXELS }, AT),
  ).join("");

  expect(sent).toBe(UP.repeat(2));
});

it("drops what was left over once the wheel turns the other way", () => {
  const reports = wheel();
  reports({ deltaY: 15, deltaMode: PIXELS }, AT);

  expect(reports({ deltaY: -15, deltaMode: PIXELS }, AT)).toBe("");
  expect(reports({ deltaY: -5, deltaMode: PIXELS }, AT)).toBe(UP);
});

it("keeps what was left over through an event that scrolls only sideways", () => {
  const reports = wheel();
  reports({ deltaY: 15, deltaMode: PIXELS }, AT);

  expect(reports({ deltaY: 0, deltaMode: PIXELS }, AT)).toBe("");
  expect(reports({ deltaY: 5, deltaMode: PIXELS }, AT)).toBe(DOWN);
});

it("reads a delta given in lines or in pages", () => {
  const reports = wheel();

  expect(reports({ deltaY: 3, deltaMode: LINES }, AT)).toBe(DOWN.repeat(3));
  expect(reports({ deltaY: -1, deltaMode: PAGES }, AT)).toBe(UP.repeat(ROWS));
});

it("sends nothing before the cell has a height", () => {
  const reports = sgrWheel({ cellHeight: () => 0, rows: () => ROWS });

  expect(reports({ deltaY: 100, deltaMode: PIXELS }, AT)).toBe("");
});
