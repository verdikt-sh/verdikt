import { describe, expect, it } from "vitest";

import { ACTUAL_SIZE } from "~/features/reader/lib/html/page-zoom";
import { documentZoom } from "~/features/reader/stores/document-zoom";

const BOX = { width: 400, height: 300 };

let next = 0;

function freshKey(): string {
  next += 1;
  return `task\npage-${next}.html`;
}

function pinchedIn(key: string): void {
  documentZoom.pinch(key, { factor: 2, at: { x: 200, y: 150 }, box: BOX });
}

describe("documentZoom", () => {
  it("shows a document at its actual size until it is pinched", () => {
    expect(documentZoom.viewOf(freshKey())).toEqual(ACTUAL_SIZE);
  });

  it("zooms where the fingers are, and keeps each document apart", () => {
    const one = freshKey();
    const two = freshKey();

    pinchedIn(one);

    expect(documentZoom.viewOf(one)).toEqual({ zoom: 2, x: -200, y: -150 });
    expect(documentZoom.viewOf(two)).toEqual(ACTUAL_SIZE);
  });

  it("pinches again around the same place of the page", () => {
    const key = freshKey();
    pinchedIn(key);

    documentZoom.pinch(key, {
      factor: 1.5,
      at: { x: 200, y: 150 },
      box: BOX,
    });

    expect(documentZoom.viewOf(key)).toEqual({ zoom: 3, x: -400, y: -300 });
  });

  it("pans a zoomed page and returns what is left for the page's scroll", () => {
    const key = freshKey();
    pinchedIn(key);

    expect(documentZoom.pan(key, { by: { x: 0, y: 400 }, box: BOX })).toEqual({
      x: 0,
      y: 250,
    });
    expect(documentZoom.viewOf(key)).toEqual({ zoom: 2, x: -200, y: -300 });
  });

  it("does not pan a page at its actual size", () => {
    const key = freshKey();

    expect(documentZoom.pan(key, { by: { x: 10, y: 40 }, box: BOX })).toEqual({
      x: 10,
      y: 40,
    });
    expect(documentZoom.viewOf(key)).toEqual(ACTUAL_SIZE);
  });

  it("keeps the zoomed page over the panel when the panel changes size", () => {
    const key = freshKey();
    pinchedIn(key);

    documentZoom.fit(key, { width: 100, height: 100 });

    expect(documentZoom.viewOf(key)).toEqual({ zoom: 2, x: -100, y: -100 });
  });
});
