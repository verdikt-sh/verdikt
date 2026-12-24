import { expect, it } from "vitest";

import {
  AT_CORNER,
  clearPlace,
  type Corner,
  type Place,
  type Size,
} from "~/lib/clear-place";

const AREA = { left: 0, top: 52, right: 1000, bottom: 800 };
const SIZE = { width: 356, height: 60 };

type Asked = { corner: Corner; from: Place; unfolded: Size };

type Drawn = { left: number; top: number; width: number };

function box({ left, top, width }: Drawn) {
  return { left, top, right: left + width, bottom: top + 28, cost: 1 };
}

function placeAmong(
  actions: ReturnType<typeof box>[],
  {
    corner = "top-right",
    from = AT_CORNER,
    unfolded = SIZE,
  }: Partial<Asked> = {},
) {
  return clearPlace({
    unfolded,
    folded: SIZE,
    corner,
    area: AREA,
    actions,
    from,
  });
}

it("stays in its corner while no action is there", () => {
  expect(placeAmong([box({ left: 20, top: 60, width: 80 })])).toEqual(
    AT_CORNER,
  );
});

it("goes below the Retry and Skip of a step it would cover at the top", () => {
  const place = placeAmong([
    box({ left: 840, top: 60, width: 60 }),
    box({ left: 910, top: 60, width: 60 }),
  ]);

  expect(place.x).toBe(0);
  expect(AREA.top + place.y).toBeGreaterThanOrEqual(88);
});

it("goes above the bar it would cover at the bottom", () => {
  const place = placeAmong([box({ left: 900, top: 760, width: 80 })], {
    corner: "bottom-right",
  });

  expect(place.x).toBe(0);
  expect(AREA.bottom - place.y).toBeLessThanOrEqual(760);
});

it("goes beside a column of actions as tall as the window", () => {
  const rows = Array.from({ length: 26 }, (_, row) =>
    box({ left: 700, top: 52 + row * 28, width: 300 }),
  );

  const place = placeAmong(rows);

  expect(AREA.right - place.x).toBeLessThanOrEqual(700);
  expect(place.y).toBe(0);
});

it("does not come back to its corner under the reader while its place stays clear", () => {
  expect(placeAmong([], { from: { x: 0, y: 48 } })).toEqual({ x: 0, y: 48 });
});

it("covers the fewest actions when the window holds nothing but actions", () => {
  const rows = Array.from({ length: 27 }, (_, row) =>
    box({ left: 0, top: 52 + row * 28, width: 1000 }),
  );

  const place = placeAmong(rows);

  const top = AREA.top + place.y;
  expect(
    rows.filter((row) => row.top < top + SIZE.height && top < row.bottom),
  ).toHaveLength(3);
});

it("comes back into a window made smaller than its place", () => {
  expect(placeAmong([], { from: { x: 900, y: 0 } })).toEqual(AT_CORNER);
});

it("takes the room a hovered stack needs when there is some, else the room of the folded one", () => {
  const unfolded = { width: 356, height: 196 };
  const below = box({ left: 700, top: 200, width: 300 });

  expect(AREA.top + placeAmong([below], { unfolded }).y).toBeGreaterThanOrEqual(
    228,
  );

  const rows = Array.from({ length: 8 }, (_, row) =>
    box({ left: 0, top: 130 + row * 90, width: 1000 }),
  );
  expect(placeAmong(rows, { unfolded })).toEqual(AT_CORNER);
});

it("covers a link rather than a button when it must cover something", () => {
  const rows = Array.from({ length: 27 }, (_, row) => ({
    ...box({ left: 0, top: 52 + row * 28, width: 1000 }),
    cost: row < 20 ? 100 : 1,
  }));

  expect(AREA.top + placeAmong(rows).y).toBeGreaterThanOrEqual(612);
});

it("leaves room for the Dismiss button that sticks out of its corner", () => {
  const row = box({ left: 0, top: 100, width: 1000 });

  expect(AREA.top + placeAmong([row]).y).toBeGreaterThanOrEqual(138);
});

it("covers the least once unfolded when only the folded stack finds a clear place", () => {
  const unfolded = { width: 356, height: 196 };
  const rows = [
    { ...box({ left: 0, top: 144, width: 1000 }), bottom: 500, cost: 100 },
    { ...box({ left: 0, top: 600, width: 1000 }), bottom: 800, cost: 1 },
  ];

  expect(AREA.top + placeAmong(rows, { unfolded }).y).toBe(520);
});
