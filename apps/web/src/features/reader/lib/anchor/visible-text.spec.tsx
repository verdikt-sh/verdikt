import { describe, expect, it } from "vitest";

import {
  boundsOf,
  offsetAt,
  scopedTextOf,
  textOf,
} from "~/features/reader/lib/anchor/visible-text";

function element(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

describe("textOf", () => {
  it("reads a row as find always did: blocks on their own line, a trailing space kept", () => {
    const row = element(
      "<h2>Title <button>x</button></h2><p>We <strong>limit</strong>\n  tokens </p><pre><code>  a\n  b</code></pre><svg><text>no</text></svg>",
    );
    expect(textOf(row).text).toBe("Title \nWe limit tokens \n  a\n  b");
  });

  it("skips what find skips", () => {
    const row = element(
      "<p>shown<span aria-hidden='true'>hidden</span><span data-find-skip>skip</span></p>",
    );
    expect(textOf(row).text).toBe("shown");
  });
});

describe("scopedTextOf", () => {
  it("trims the text and leaves the excluded elements out", () => {
    const root = element(
      "<p> a <em>b</em> </p><ul><li>nested</li></ul><p>c </p>",
    );
    expect(
      scopedTextOf({ root, excluded: (child) => child.tagName === "UL" }).text,
    ).toBe("a b\nc");
  });

  it("keeps the whitespace of a pre root", () => {
    const [root] = element("<pre><code>  a\n\n  b\n</code></pre>").children;
    if (root === undefined) throw new Error("no pre");
    expect(scopedTextOf({ root, excluded: () => false }).text).toBe(
      "  a\n\n  b",
    );
  });
});

describe("boundsOf", () => {
  it("maps a span of the text back to its text nodes", () => {
    const row = element("<p>We <strong>limit</strong> tokens</p>");
    const { segments } = textOf(row);
    const bounds = boundsOf(segments, { start: 3, length: 8 });
    expect(bounds?.start.node.data).toBe("limit");
    expect(bounds?.start.offset).toBe(0);
    expect(bounds?.end.node.data).toBe(" tokens");
    expect(bounds?.end.offset).toBe(3);
  });

  it("finds nothing past the end of the text", () => {
    const { segments } = textOf(element("<p>short</p>"));
    expect(boundsOf(segments, { start: 3, length: 9 })).toBeNull();
  });
});

describe("offsetAt", () => {
  it("gives back the offsets boundsOf maps to text nodes", () => {
    const row = element("<p>We <strong>limit</strong>   tokens</p>");
    const { text, segments } = scopedTextOf({
      root: row,
      excluded: () => false,
    });
    expect(text).toBe("We limit tokens");
    const bounds = boundsOf(segments, { start: 3, length: 8 });
    if (bounds === null) throw new Error("no bounds");
    expect(offsetAt({ segments, ...bounds.start })).toBe(3);
    expect(offsetAt({ segments, ...bounds.end })).toBe(11);
  });

  it("places a point in folded whitespace after the visible text before it", () => {
    const row = element("<p>a   b</p>");
    const { segments } = scopedTextOf({ root: row, excluded: () => false });
    const node = row.querySelector("p")?.firstChild;
    if (!node) throw new Error("no text");
    expect(offsetAt({ segments, node, offset: 3 })).toBe(2);
  });

  it("reads an element as the container of the point", () => {
    const row = element("<p>one<br>two</p>");
    const { text, segments } = scopedTextOf({
      root: row,
      excluded: () => false,
    });
    expect(text).toBe("one\ntwo");
    const paragraph = row.querySelector("p");
    if (paragraph === null) throw new Error("no paragraph");
    expect(offsetAt({ segments, node: paragraph, offset: 0 })).toBe(0);
    expect(offsetAt({ segments, node: paragraph, offset: 2 })).toBe(3);
    expect(offsetAt({ segments, node: paragraph, offset: 3 })).toBe(7);
  });

  it("places nothing in a text without segments", () => {
    const row = element("<p> </p>");
    const { segments } = scopedTextOf({ root: row, excluded: () => false });
    expect(offsetAt({ segments, node: row, offset: 0 })).toBeNull();
  });
});
