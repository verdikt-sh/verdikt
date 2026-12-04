import { describe, expect, it } from "vitest";

import {
  ACTUAL_SIZE,
  fitWidth,
  MAX_ZOOM,
  MIN_ZOOM,
  scaled,
  zoomedIn,
  zoomedOut,
} from "~/features/reader/lib/html/page-zoom";

describe("zoomedIn and zoomedOut", () => {
  it("step through the browser's zoom levels", () => {
    expect(zoomedIn(ACTUAL_SIZE)).toBe(1.1);
    expect(zoomedIn(1.1)).toBe(1.25);
    expect(zoomedOut(ACTUAL_SIZE)).toBe(0.9);
    expect(zoomedOut(0.9)).toBe(0.8);
  });

  it("snap a level between two steps to the next step", () => {
    expect(zoomedIn(1.13)).toBe(1.25);
    expect(zoomedOut(1.13)).toBe(1.1);
  });

  it("stop at the bounds", () => {
    expect(zoomedIn(MAX_ZOOM)).toBe(MAX_ZOOM);
    expect(zoomedOut(MIN_ZOOM)).toBe(MIN_ZOOM);
  });
});

describe("scaled", () => {
  it("multiplies the level and keeps it within the bounds", () => {
    expect(scaled(1, 1.5)).toBe(1.5);
    expect(scaled(4, 4)).toBe(MAX_ZOOM);
    expect(scaled(0.5, 0.1)).toBe(MIN_ZOOM);
  });

  it("ignores a factor that is not a positive number", () => {
    expect(scaled(1.5, Number.NaN)).toBe(1.5);
    expect(scaled(1.5, 0)).toBe(1.5);
    expect(scaled(1.5, -2)).toBe(1.5);
  });
});

describe("fitWidth", () => {
  it("keeps the actual size for a page that fits the panel", () => {
    expect(fitWidth(1, { width: 600, viewport: 600 })).toBe(1);
  });

  it("zooms out just enough to show a page wider than the panel", () => {
    expect(fitWidth(1, { width: 1200, viewport: 600 })).toBe(0.5);
  });

  it("measures the panel at the current level", () => {
    expect(fitWidth(2, { width: 1200, viewport: 300 })).toBe(0.5);
  });

  it("never zooms in past the actual size", () => {
    expect(fitWidth(0.5, { width: 1000, viewport: 1000 })).toBe(0.5);
    expect(fitWidth(2, { width: 300, viewport: 300 })).toBe(1);
  });

  it("stops at the smallest level", () => {
    expect(fitWidth(1, { width: 10_000, viewport: 500 })).toBe(MIN_ZOOM);
  });
});
