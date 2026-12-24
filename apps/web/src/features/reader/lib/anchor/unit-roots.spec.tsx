import { describe, expect, it } from "vitest";

import {
  unitRootOf,
  unitRootsOf,
  unitTextOf,
} from "~/features/reader/lib/anchor/unit-roots";

function texts(html: string): string[] {
  const block = document.createElement("div");
  block.innerHTML = html;
  return unitRootsOf(block).map((root) => unitTextOf(root).text);
}

describe("unitRootsOf and unitTextOf", () => {
  it("reads each innermost text block once, without its nested blocks", () => {
    expect(
      texts(
        "<ul><li>first<ul><li>nested <em>one</em></li></ul></li><li><p>loose</p><p>more</p></li></ul>",
      ),
    ).toEqual(["first", "nested one", "loose", "more"]);
  });

  it("joins the paragraphs of a tight item around its code block", () => {
    expect(
      texts(
        "<ul><li>before<pre><code>const x = 1;\n</code></pre>after</li></ul>",
      ),
    ).toEqual(["before\nafter", "const x = 1;"]);
  });

  it("reads table cells, the empty one too", () => {
    expect(
      texts(
        "<table><thead><tr><th>A</th></tr></thead><tbody><tr><td> </td></tr></tbody></table>",
      ),
    ).toEqual(["A", ""]);
  });

  it("leaves out a callout title, hidden parts and diff marks", () => {
    expect(
      texts(
        "<div><p class='markdown-alert-title'>Note</p><p>Body</p></div><div aria-hidden='true'><p>gone</p></div><pre><span><span data-mark>+</span>  added</span>\n</pre>",
      ),
    ).toEqual(["Body", "  added"]);
  });

  it("reads a checkbox item without its box", () => {
    expect(
      texts("<ul><li><label><input type='checkbox'> Done</label></li></ul>"),
    ).toEqual(["Done"]);
  });
});

function row(html: string): HTMLElement {
  const block = document.createElement("div");
  block.dataset.block = "0";
  block.innerHTML = html;
  return block;
}

describe("unitRootOf", () => {
  it("finds the innermost unit root around a node", () => {
    const block = row(
      "<ul><li>first <em>word</em><ul><li>nested</li></ul></li></ul>",
    );
    const [outer, inner] = block.querySelectorAll("li");
    const word = block.querySelector("em")?.firstChild;
    if (!word || !outer || !inner?.firstChild) throw new Error("no nodes");
    expect(unitRootOf(word)).toBe(outer);
    expect(unitRootOf(inner.firstChild)).toBe(inner);
    expect(unitRootOf(inner)).toBe(inner);
  });

  it("finds nothing between units, in a callout title, or outside a block", () => {
    const block = row(
      "<div><p class='markdown-alert-title'>Note</p><p>Body</p></div><ul><li><p>loose</p></li></ul>",
    );
    const title = block.querySelector("p")?.firstChild;
    const item = block.querySelector("li");
    if (!title || item === null) throw new Error("no nodes");
    expect(unitRootOf(title)).toBeNull();
    expect(unitRootOf(item)).toBeNull();
    expect(unitRootOf(block)).toBeNull();
    const loose = document.createElement("p");
    loose.textContent = "alone";
    expect(unitRootOf(loose)).toBeNull();
  });
});
