import { describe, expect, it } from "vitest";

import { anchorRanges } from "~/features/reader/lib/anchor/paint";

const ROW = "<ul><li>first</li><li>We <strong>limit</strong> tokens</li></ul>";

function row(html: string): HTMLElement {
  const element = document.createElement("div");
  element.innerHTML = html;
  return element;
}

describe("anchorRanges", () => {
  it("returns a static range over the text nodes of the quote", () => {
    const [painted] = anchorRanges({
      element: row(ROW),
      marks: [
        {
          id: "thread-1",
          placement: { block: 0, unit: 1, start: 3, end: 11 },
          exact: "limit to",
        },
      ],
    });
    expect(painted?.id).toBe("thread-1");
    const range = painted?.range;
    expect(range?.startContainer.textContent).toBe("limit");
    expect(range?.startOffset).toBe(0);
    expect(range?.endContainer.textContent).toBe(" tokens");
    expect(range?.endOffset).toBe(3);
  });

  it("returns nothing when the text no longer matches the quote", () => {
    expect(
      anchorRanges({
        element: row(ROW),
        marks: [
          {
            id: "thread-1",
            placement: { block: 0, unit: 1, start: 3, end: 8 },
            exact: "other",
          },
        ],
      }),
    ).toEqual([]);
  });

  it("returns nothing when the unit root is missing", () => {
    expect(
      anchorRanges({
        element: row(ROW),
        marks: [
          {
            id: "thread-1",
            placement: { block: 0, unit: 5, start: 0, end: 5 },
            exact: "first",
          },
        ],
      }),
    ).toEqual([]);
  });
});
