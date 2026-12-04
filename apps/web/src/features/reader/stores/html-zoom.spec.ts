import { describe, expect, it } from "vitest";

import { htmlZoom } from "~/features/reader/stores/html-zoom";

let next = 0;

function freshKey(): string {
  next += 1;
  return `task\npage-${next}.html`;
}

describe("htmlZoom", () => {
  it("shows a document at its actual size until it is zoomed", () => {
    expect(htmlZoom.levelOf(freshKey())).toBe(1);
  });

  it("keeps each document's level apart", () => {
    const one = freshKey();
    const two = freshKey();

    htmlZoom.zoom(one, "in");
    htmlZoom.zoom(two, "out");

    expect(htmlZoom.levelOf(one)).toBe(1.1);
    expect(htmlZoom.levelOf(two)).toBe(0.9);
  });

  it("scales by a pinch and goes back to the actual size", () => {
    const key = freshKey();

    htmlZoom.scale(key, 2);
    expect(htmlZoom.levelOf(key)).toBe(2);

    htmlZoom.zoom(key, "actual");
    expect(htmlZoom.levelOf(key)).toBe(1);
  });

  it("fits a page wider than the panel at once", () => {
    const key = freshKey();
    htmlZoom.measured(key, { width: 1200, viewport: 600 });

    htmlZoom.fit(key);

    expect(htmlZoom.levelOf(key)).toBe(0.5);
  });

  it("measures the page at its actual size first when it already fits, then fits it", () => {
    const key = freshKey();
    htmlZoom.scale(key, 0.25);
    htmlZoom.measured(key, { width: 2400, viewport: 2400 });

    htmlZoom.fit(key);
    expect(htmlZoom.levelOf(key)).toBe(1);

    htmlZoom.measured(key, { width: 1200, viewport: 600 });
    expect(htmlZoom.levelOf(key)).toBe(0.5);

    htmlZoom.measured(key, { width: 1200, viewport: 1200 });
    expect(htmlZoom.levelOf(key)).toBe(0.5);
  });

  it("stays at the actual size when the page fits there", () => {
    const key = freshKey();
    htmlZoom.scale(key, 0.5);
    htmlZoom.measured(key, { width: 1200, viewport: 1200 });

    htmlZoom.fit(key);
    htmlZoom.measured(key, { width: 600, viewport: 600 });

    expect(htmlZoom.levelOf(key)).toBe(1);
  });

  it("does nothing when the page already fits at the actual size", () => {
    const key = freshKey();
    htmlZoom.measured(key, { width: 600, viewport: 600 });

    htmlZoom.fit(key);
    htmlZoom.measured(key, { width: 900, viewport: 300 });

    expect(htmlZoom.levelOf(key)).toBe(1);
  });

  it("fits a page never measured once it reports its width", () => {
    const key = freshKey();
    htmlZoom.scale(key, 2);

    htmlZoom.fit(key);
    htmlZoom.measured(key, { width: 900, viewport: 600 });

    expect(htmlZoom.levelOf(key)).toBeCloseTo(0.67, 2);
  });

  it("drops a pending fit when the reader zooms by hand", () => {
    const key = freshKey();
    htmlZoom.scale(key, 0.5);
    htmlZoom.measured(key, { width: 1200, viewport: 1200 });

    htmlZoom.fit(key);
    htmlZoom.zoom(key, "in");
    htmlZoom.measured(key, { width: 1200, viewport: 600 });

    expect(htmlZoom.levelOf(key)).toBe(1.1);
  });
});
