import { afterEach, describe, expect, it } from "vitest";

import { captureAnchor } from "~/features/reader/lib/anchor/capture";
import type {
  AnchorUnit,
  UnitKind,
} from "~/features/reader/lib/anchor/quote-anchor";
import {
  unitRootsOf,
  unitTextOf,
} from "~/features/reader/lib/anchor/unit-roots";

const LONG = "We limit every token to one hundred requests per minute.";

function kindOf(root: Element, pre: UnitKind): UnitKind {
  if (root.tagName === "PRE") return pre;
  if (root.tagName === "LI") return "list-item";
  if (root.tagName === "TD" || root.tagName === "TH") return "table-cell";
  return "block";
}

function page(rows: string[], pre: UnitKind = "code") {
  const list = document.createElement("div");
  list.innerHTML = rows
    .map((html, index) => `<div data-block="${index}">${html}</div>`)
    .join("");
  document.body.append(list);
  const blocks: AnchorUnit[][] = [
    ...list.querySelectorAll<HTMLElement>("[data-block]"),
  ].map((block) =>
    unitRootsOf(block).map((root) => ({
      kind: kindOf(root, pre),
      text: unitTextOf(root).text,
      lines: [0, 1],
    })),
  );
  return { list, blocks };
}

function textIn(list: Element, selector: string): Text {
  const node = list.querySelector(selector)?.firstChild;
  if (!(node instanceof Text)) throw new Error(`no text in ${selector}`);
  return node;
}

function rangeOf(
  start: [Node, number],
  end: [Node, number] = start,
): AbstractRange {
  const range = document.createRange();
  range.setStart(...start);
  range.setEnd(...end);
  return range;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("captureAnchor", () => {
  it("anchors a long quote inside one unit without context", () => {
    const { list, blocks } = page([`<p>${LONG}</p>`]);
    const text = textIn(list, "p");
    const capture = captureAnchor({
      range: rangeOf([text, 3], [text, 44]),
      blocks,
    });
    expect(capture).toEqual({
      anchor: {
        unit: "block",
        exact: "limit every token to one hundred requests",
        prefix: null,
        suffix: null,
      },
      placement: { block: 0, unit: 0, start: 3, end: 44 },
    });
    expect(Object.keys(capture?.anchor ?? {}).toSorted()).toEqual([
      "exact",
      "prefix",
      "suffix",
      "unit",
    ]);
  });

  it("keeps the context of a short quote, empty at the edge of the unit", () => {
    const { list, blocks } = page([`<p>${LONG}</p>`]);
    const text = textIn(list, "p");
    expect(
      captureAnchor({ range: rangeOf([text, 3], [text, 8]), blocks })?.anchor,
    ).toEqual({
      unit: "block",
      exact: "limit",
      prefix: "We ",
      suffix: " every token to one hundred requ",
    });
    expect(
      captureAnchor({ range: rangeOf([text, 0], [text, 2]), blocks })?.anchor
        .prefix,
    ).toBe("");
  });

  it("keeps the context of a long quote the document holds twice", () => {
    const { list, blocks } = page([`<p>${LONG}</p>`, `<p>Again: ${LONG}</p>`]);
    const text = textIn(list, "p");
    expect(
      captureAnchor({ range: rangeOf([text, 0], [text, LONG.length]), blocks })
        ?.anchor,
    ).toEqual({ unit: "block", exact: LONG, prefix: "", suffix: "" });
  });

  it("keeps the part of the first unit of a selection over two paragraphs", () => {
    const { list, blocks } = page([`<p>First part here.</p><p>Second.</p>`]);
    const capture = captureAnchor({
      range: rangeOf([textIn(list, "p"), 6], [textIn(list, "p + p"), 3]),
      blocks,
    });
    expect(capture?.anchor.exact).toBe("part here.");
    expect(capture?.placement).toEqual({
      block: 0,
      unit: 0,
      start: 6,
      end: 16,
    });
  });

  it("takes the next unit it touches when the selection starts at the end of one", () => {
    const { list, blocks } = page([`<p>First.</p><p>Second.</p>`]);
    const capture = captureAnchor({
      range: rangeOf([textIn(list, "p"), 6], [textIn(list, "p + p"), 3]),
      blocks,
    });
    expect(capture?.anchor.exact).toBe("Sec");
    expect(capture?.placement).toEqual({ block: 0, unit: 1, start: 0, end: 3 });
  });

  it("takes the next block it touches when the selection starts at the end of a paragraph", () => {
    const { list, blocks } = page([
      `<p>Ends here.  </p>`,
      `<hr>`,
      `<ul><li>Nested <ul><li>inner item</li></ul></li></ul>`,
    ]);
    const nested = list.querySelectorAll("li")[1]?.firstChild;
    if (!(nested instanceof Text)) throw new Error("no item");
    const capture = captureAnchor({
      range: rangeOf([textIn(list, "p"), 10], [nested, 5]),
      blocks,
    });
    expect(capture?.anchor.exact).toBe("Nested");
    expect(capture?.placement).toEqual({ block: 2, unit: 0, start: 0, end: 6 });
  });

  it("captures nothing when no unit the selection touches holds text after an empty start", () => {
    const { list, blocks } = page([`<p>Ends.</p>`, `<hr>`]);
    const rule = list.querySelector("hr")?.parentElement;
    if (!rule) throw new Error("no block");
    expect(
      captureAnchor({
        range: rangeOf([textIn(list, "p"), 5], [rule, 1]),
        blocks,
      }),
    ).toBeNull();
  });

  it("keeps the whole unit when the selection ends at the start of the next one", () => {
    const { list, blocks } = page([`<p>Whole line.</p>`, `<p>Next.</p>`]);
    const next = list.querySelectorAll("p")[1];
    if (next === undefined) throw new Error("no paragraph");
    expect(
      captureAnchor({
        range: rangeOf([textIn(list, "p"), 0], [next, 0]),
        blocks,
      })?.anchor.exact,
    ).toBe("Whole line.");
  });

  it("starts at the first unit the selection crosses when it starts outside one", () => {
    const { list, blocks } = page([
      `<div><p class="markdown-alert-title">Note</p><p>Body text.</p></div>`,
    ]);
    const capture = captureAnchor({
      range: rangeOf([textIn(list, "p"), 1], [textIn(list, "p + p"), 4]),
      blocks,
    });
    expect(capture?.anchor.exact).toBe("Body");
    expect(capture?.placement).toEqual({ block: 0, unit: 0, start: 0, end: 4 });
  });

  it("drops the whitespace at the edges", () => {
    const { list, blocks } = page([`<p>We limit every token.</p>`]);
    const text = textIn(list, "p");
    expect(
      captureAnchor({ range: rangeOf([text, 2], [text, 9]), blocks })
        ?.placement,
    ).toEqual({ block: 0, unit: 0, start: 3, end: 8 });
  });

  it("widens the edges rather than cut a surrogate pair", () => {
    const { list, blocks } = page([`<p>go 🚦🚦 now</p>`]);
    const text = textIn(list, "p");
    expect(
      captureAnchor({ range: rangeOf([text, 4], [text, 6]), blocks })?.anchor
        .exact,
    ).toBe("🚦🚦");
  });

  it("captures nothing for a quote too long to keep", () => {
    const long = "a".repeat(1_048_577);
    const { list, blocks } = page([`<p>${long}</p>`]);
    const text = textIn(list, "p");
    expect(
      captureAnchor({ range: rangeOf([text, 0], [text, long.length]), blocks }),
    ).toBeNull();
  });

  it("captures nothing for an empty selection, whitespace only, or outside a block", () => {
    const { list, blocks } = page([`<p>a   b</p>`]);
    const text = textIn(list, "p");
    expect(captureAnchor({ range: rangeOf([text, 1]), blocks })).toBeNull();
    expect(
      captureAnchor({ range: rangeOf([text, 1], [text, 4]), blocks }),
    ).toBeNull();
    expect(
      captureAnchor({ range: rangeOf([list, 0], [text, 1]), blocks }),
    ).toBeNull();
  });

  it("captures nothing when the start block has no unit the selection crosses", () => {
    const { list, blocks } = page([`<hr>`, `<p>After.</p>`]);
    const rule = list.querySelector("hr")?.parentElement;
    if (!rule) throw new Error("no block");
    expect(
      captureAnchor({
        range: rangeOf([rule, 0], [textIn(list, "p"), 3]),
        blocks,
      }),
    ).toBeNull();
  });

  it("captures nothing in an empty cell", () => {
    const { list, blocks } = page([
      `<table><tbody><tr><td> </td><td>Full</td></tr></tbody></table>`,
    ]);
    const empty = textIn(list, "td");
    expect(
      captureAnchor({ range: rangeOf([empty, 0], [empty, 1]), blocks }),
    ).toBeNull();
  });

  it("anchors in a code block, a table cell and a tight list item", () => {
    const { list, blocks } = page([
      `<pre><code>  const x = 1;\n</code></pre>`,
      `<table><tbody><tr><td>Fixed</td><td>Sliding window</td></tr></tbody></table>`,
      `<ul><li>tight item</li></ul>`,
    ]);
    const code = textIn(list, "code");
    expect(
      captureAnchor({ range: rangeOf([code, 0], [code, 7]), blocks }),
    ).toEqual({
      anchor: { unit: "code", exact: "const", prefix: "  ", suffix: " x = 1;" },
      placement: { block: 0, unit: 0, start: 2, end: 7 },
    });
    const cell = textIn(list, "td + td");
    expect(
      captureAnchor({ range: rangeOf([cell, 0], [cell, 7]), blocks }),
    ).toEqual({
      anchor: {
        unit: "table-cell",
        exact: "Sliding",
        prefix: "",
        suffix: " window",
      },
      placement: { block: 1, unit: 1, start: 0, end: 7 },
    });
    const item = textIn(list, "li");
    expect(
      captureAnchor({ range: rangeOf([item, 6], [item, 10]), blocks })?.anchor,
    ).toEqual({
      unit: "list-item",
      exact: "item",
      prefix: "tight ",
      suffix: "",
    });
  });

  it("leaves the marks of a change card out of the quote", () => {
    const { list, blocks } = page(
      [
        `<pre><span><span data-mark>+</span>  added line</span>\n<span><span data-mark>-</span>  removed</span></pre>`,
      ],
      "change",
    );
    const mark = textIn(list, "[data-mark]");
    const added = list.querySelector("pre > span")?.lastChild;
    if (!added) throw new Error("no line");
    expect(
      captureAnchor({ range: rangeOf([mark, 0], [added, 7]), blocks }),
    ).toEqual({
      anchor: {
        unit: "change",
        exact: "added",
        prefix: "  ",
        suffix: " line\n  removed",
      },
      placement: { block: 0, unit: 0, start: 2, end: 7 },
    });
  });
});
