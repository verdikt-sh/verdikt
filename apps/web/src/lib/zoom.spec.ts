import { expect, it } from "vitest";

import {
  clearRoom,
  fit,
  KEY_IN,
  KEY_OUT,
  opening,
  pan,
  PAN_STEP,
  wheelFactor,
  wheelPan,
  zoomAt,
} from "~/lib/zoom";

it("leaves a smaller margin in a small canvas when the margin shrinks", () => {
  const canvas = { width: 460, height: 180 };
  const drawing = { width: 200, height: 360 };
  expect(fit(canvas, { ...drawing, margin: "shrinks" }).k).toBeCloseTo(1 / 3);
  expect(fit(canvas, drawing).k).toBeCloseTo(68 / 360);
});

it("fits a small drawing above its natural size, centred with 56 px to spare", () => {
  const view = fit({ width: 1358, height: 774 }, { width: 699, height: 171 });

  expect(view.k).toBeCloseTo(1.78255, 4);
  expect(view.x).toBeCloseTo(56, 4);
  expect(view.y).toBeCloseTo(234.592, 2);
});

it("fits a tall drawing to the height of the canvas", () => {
  const view = fit({ width: 1000, height: 612 }, { width: 200, height: 1000 });

  expect(view.k).toBeCloseTo(0.5, 6);
  expect(view.x).toBeCloseTo(450, 6);
  expect(view.y).toBeCloseTo(56, 6);
});

it("never fits a tiny drawing beyond 600 %", () => {
  expect(fit({ width: 1358, height: 774 }, { width: 10, height: 10 }).k).toBe(
    6,
  );
});

it("keeps the point under the pointer where it was", () => {
  const view = { k: 2, x: 100, y: 50 };
  const at = { x: 300, y: 250 };

  const zoomed = zoomAt(view, { factor: 1.5, at, fitK: 1 });

  expect(zoomed.k).toBe(3);
  expect((at.x - zoomed.x) / zoomed.k).toBeCloseTo((at.x - view.x) / view.k);
  expect((at.y - zoomed.y) / zoomed.k).toBeCloseTo((at.y - view.y) / view.k);
});

it("stops zooming at 25 % and at 600 %", () => {
  const at = { x: 0, y: 0 };

  expect(
    zoomAt({ k: 0.3, x: 0, y: 0 }, { factor: KEY_OUT, at, fitK: 1 }).k,
  ).toBe(0.25);
  expect(zoomAt({ k: 5, x: 0, y: 0 }, { factor: KEY_IN, at, fitK: 1 }).k).toBe(
    6,
  );
});

it("leaves a view at its bound where it is", () => {
  const view = { k: 6, x: 12, y: 34 };

  expect(
    zoomAt(view, { factor: KEY_IN, at: { x: 500, y: 500 }, fitK: 1 }),
  ).toEqual(view);
});

it("lets a drawing that fits below 25 % stay at its fit, and zoom in from there", () => {
  const fitted = fit(
    { width: 1000, height: 612 },
    { width: 20_000, height: 100 },
  );
  const at = { x: 500, y: 306 };

  expect(fitted.k).toBeCloseTo(0.0444, 4);
  expect(zoomAt(fitted, { factor: KEY_OUT, at, fitK: fitted.k })).toEqual(
    fitted,
  );
  expect(zoomAt(fitted, { factor: KEY_IN, at, fitK: fitted.k }).k).toBeCloseTo(
    0.0555,
    4,
  );
});

it("never zooms in on a zoom out", () => {
  const view = { k: 0.1, x: 0, y: 0 };

  expect(
    zoomAt(view, { factor: KEY_OUT, at: { x: 0, y: 0 }, fitK: 0.5 }),
  ).toEqual(view);
});

it.each([[{ width: 100, height: 80 }], [{ width: 0, height: 0 }]])(
  "fits a drawing above nothing, even on a canvas of %o",
  (canvas) => {
    expect(fit(canvas, { width: 200, height: 100 }).k).toBeGreaterThan(0);
  },
);

it("moves the drawing by what it is given", () => {
  expect(pan({ k: 2, x: 10, y: 20 }, { x: PAN_STEP, y: -PAN_STEP })).toEqual({
    k: 2,
    x: 58,
    y: -28,
  });
});

it("zooms in on a wheel that goes up and out on one that goes down", () => {
  expect(wheelFactor({ deltaY: -100, ctrlKey: false })).toBeCloseTo(
    Math.exp(0.22),
  );
  expect(wheelFactor({ deltaY: 100, ctrlKey: false })).toBeCloseTo(
    Math.exp(-0.22),
  );
});

it("zooms faster on a pinch than on a wheel", () => {
  expect(wheelFactor({ deltaY: -10, ctrlKey: true })).toBeCloseTo(
    Math.exp(0.12),
  );
  expect(wheelFactor({ deltaY: -10, ctrlKey: true })).toBeGreaterThan(
    wheelFactor({ deltaY: -10, ctrlKey: false }),
  );
});

it("opens a drawing too big to read at a readable size, on where it starts", () => {
  const view = opening(
    { width: 600, height: 300 },
    {
      width: 400,
      height: 2000,
      readable: 0.85,
      start: { x: 200, y: 10 },
    },
  );

  expect(view.k).toBe(0.85);
  expect(view.x).toBeCloseTo((600 - 400 * 0.85) / 2, 6);
  expect(view.y).toBeCloseTo(34 - 8.5, 6);
});

it("opens a drawing that fits at a readable size as a whole", () => {
  const canvas = { width: 600, height: 300 };
  const drawing = { width: 300, height: 100, largest: 1 };

  expect(
    opening(canvas, { ...drawing, readable: 0.85, start: { x: 0, y: 0 } }),
  ).toEqual(fit(canvas, drawing));
});

it("opens a drawing too big to read on the middle of the step it is given", () => {
  const view = opening(
    { width: 600, height: 300 },
    {
      width: 400,
      height: 2000,
      readable: 0.85,
      start: { x: 200, y: 1000 },
      centred: true,
    },
  );

  expect(view.y + 1000 * view.k).toBeCloseTo(150, 6);
});

it("keeps to the room beside what covers the canvas, or above it when that is too narrow", () => {
  const canvas = { left: 260, top: 84, width: 720, height: 716 };

  expect(
    clearRoom({ canvas, over: { left: 600, top: 200 }, narrowest: 240 }),
  ).toEqual({
    width: 340,
    height: 716,
  });
  expect(
    clearRoom({ canvas, over: { left: 276, top: 484 }, narrowest: 240 }),
  ).toEqual({
    width: 720,
    height: 400,
  });
});

it("moves a view against the wheel", () => {
  expect(wheelPan({ deltaX: 10, deltaY: -20 })).toEqual({ x: -10, y: 20 });
});
