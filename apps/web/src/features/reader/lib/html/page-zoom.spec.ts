import { describe, expect, it } from "vitest";

import {
  ACTUAL_SIZE,
  clamped,
  framePoint,
  MAX_ZOOM,
  panned,
  zoomedAt,
} from "~/features/reader/lib/html/page-zoom";

const BOX = { width: 400, height: 300 };

describe("zoomedAt", () => {
  it("keeps the point under the fingers where it was", () => {
    const at = { x: 100, y: 200 };
    const view = zoomedAt(ACTUAL_SIZE, { factor: 2, at, box: BOX });

    expect(view.zoom).toBe(2);
    expect(view.x + 100 * view.zoom).toBeCloseTo(at.x);
    expect(view.y + 200 * view.zoom).toBeCloseTo(at.y);
  });

  it("goes back to the whole page when pinched out, never smaller", () => {
    const zoomed = zoomedAt(ACTUAL_SIZE, {
      factor: 3,
      at: { x: 300, y: 250 },
      box: BOX,
    });

    expect(
      zoomedAt(zoomed, { factor: 0.1, at: { x: 0, y: 0 }, box: BOX }),
    ).toEqual(ACTUAL_SIZE);
  });

  it("stops at the largest zoom", () => {
    const view = zoomedAt(ACTUAL_SIZE, {
      factor: 50,
      at: { x: 0, y: 0 },
      box: BOX,
    });

    expect(view.zoom).toBe(MAX_ZOOM);
  });

  it("ignores a factor that is not a number above zero", () => {
    for (const factor of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        zoomedAt(ACTUAL_SIZE, { factor, at: { x: 0, y: 0 }, box: BOX }),
      ).toBe(ACTUAL_SIZE);
    }
  });
});

describe("panned", () => {
  const twice = { zoom: 2, x: -100, y: -100 };

  it("moves the zoomed page under the panel", () => {
    expect(panned(twice, { by: { x: 50, y: 20 }, box: BOX })).toEqual({
      view: { zoom: 2, x: -150, y: -120 },
      rest: { x: 0, y: 0 },
    });
  });

  it("hands back what goes past an edge, for the page to scroll", () => {
    expect(panned(twice, { by: { x: 0, y: 500 }, box: BOX })).toEqual({
      view: { zoom: 2, x: -100, y: -300 },
      rest: { x: 0, y: 300 },
    });
    expect(panned(twice, { by: { x: -500, y: 0 }, box: BOX })).toEqual({
      view: { zoom: 2, x: 0, y: -100 },
      rest: { x: -400, y: 0 },
    });
  });
});

describe("clamped", () => {
  it("keeps the panel covered when the panel grows", () => {
    expect(
      clamped({ zoom: 2, x: -380, y: -280 }, { width: 600, height: 300 }),
    ).toEqual({ zoom: 2, x: -380, y: -280 });
    expect(
      clamped({ zoom: 2, x: -380, y: -280 }, { width: 300, height: 100 }),
    ).toEqual({ zoom: 2, x: -300, y: -100 });
  });

  it("snaps a zoom just above the page's size back to it", () => {
    expect(clamped({ zoom: 1.01, x: -3, y: -2 }, BOX)).toBe(ACTUAL_SIZE);
  });
});

describe("framePoint", () => {
  it("places a point of the page in the panel", () => {
    expect(framePoint({ zoom: 2, x: -100, y: -40 }, { x: 60, y: 30 })).toEqual({
      x: 20,
      y: 20,
    });
  });
});
