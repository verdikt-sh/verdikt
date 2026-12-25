import { describe, expect, it } from "vitest";

import { sanitizedHtml } from "~/features/reader/lib/markdown/sanitize";

function clean(html: string): string {
  return sanitizedHtml({ owner: {}, part: "html", html });
}

describe("sanitizedHtml", () => {
  it("keeps what markdown-it writes", () => {
    const html =
      '<h2>Title</h2>\n<p>A <strong>b</strong> <em>c</em> <code>d</code> <a href="https://example.com" title="t">e</a> <img src="x.png" alt="f"></p>\n<ol start="3">\n<li><del>g</del></li>\n</ol>\n<table>\n<thead>\n<tr>\n<th style="text-align:right">h</th>\n</tr>\n</thead>\n</table>\n';
    expect(clean(html)).toBe(html);
  });

  it("removes a tag or an attribute outside its lists", () => {
    expect(
      clean(
        '<p onclick="steal()" data-x="1">a<script>steal()</script><iframe src="x"></iframe></p><a href="javascript:steal()">b</a>',
      ),
    ).toBe("<p>a</p><a>b</a>");
  });

  it("keeps only a text alignment in a style", () => {
    expect(
      clean(
        '<td style="text-align:center">a</td><p style="background:url(x)">b</p>',
      ),
    ).toBe("a<p>b</p>");
  });

  it("keeps a task checkbox with its state only, always disabled, and drops any other input", () => {
    expect(
      clean(
        '<label class="task-list-item-label"><input type="checkbox" class="task-list-item-checkbox" checked="checked" title="t" name="n"> Done</label><input type="text" value="x"><input checked="checked">',
      ),
    ).toBe(
      '<label class="task-list-item-label"><input type="checkbox" checked="checked" disabled="disabled"> Done</label>',
    );
  });

  it("keeps the classes of task lists and callouts, and no other", () => {
    const kept =
      '<ul class="task-list-container"><li class="task-list-item">a</li></ul><div class="markdown-alert markdown-alert-note"><p class="markdown-alert-title">NOTE</p></div>';
    expect(clean(kept)).toBe(kept);
    expect(
      clean(
        '<span class="x">a</span><a class="x" href="#a">b</a><code class="x">c</code><td class="x">d</td>',
      ),
    ).toBe('<span>a</span><a href="#a">b</a><code>c</code>d');
  });

  it("keeps an attribute only on the tag that carries it", () => {
    expect(
      clean(
        '<p title="t" start="2" src="x.png" href="https://example.com" alt="a" style="text-align:left" type="checkbox" checked="checked" disabled="disabled">a</p><ul start="2"><li>b</li></ul>',
      ),
    ).toBe("<p>a</p><ul><li>b</li></ul>");
  });

  it("keeps a link to the web, to a mail, to an anchor or to a relative path only", () => {
    const kept = [
      "https://example.com/a?b#c",
      "http://example.com",
      "mailto:alex@example.com",
      "#section",
      "docs/plan.md",
      "../task.md#goal",
      "/abs/path.md",
    ];
    for (const href of kept) {
      const html = `<a href="${href}">x</a>`;
      expect(clean(html)).toBe(html);
    }
    const dropped = [
      "javascript:alert(1)",
      "data:text/html,x",
      "vbscript:x",
      "ftp://example.com",
      "tel:123",
      "file:///etc/passwd",
      "//example.com/x",
      " JavaScript:alert(1)",
    ];
    for (const href of dropped) {
      expect(clean(`<a href="${href}">x</a>`)).toBe("<a>x</a>");
    }
  });

  it("keeps an image from the web or a relative path only", () => {
    for (const src of ["https://example.com/a.png", "images/a.png"]) {
      const html = `<img src="${src}" alt="a">`;
      expect(clean(html)).toBe(html);
    }
    for (const src of [
      "data:image/png;base64,AAAA",
      "javascript:x",
      "#a",
      "mailto:a@example.com",
    ]) {
      expect(clean(`<img src="${src}" alt="a">`)).toBe('<img alt="a">');
    }
  });

  it("sanitises each part of a block only once", () => {
    const owner = {};
    const piece = (part: string, html: string) =>
      sanitizedHtml({ owner, part, html });
    expect(piece("heading", "<p>first</p>")).toBe("<p>first</p>");
    expect(piece("heading", "<p>second</p>")).toBe("<p>first</p>");
    expect(piece("note-0", "<p>second</p>")).toBe("<p>second</p>");
    expect(clean("<p>second</p>")).toBe("<p>second</p>");
  });

  it("keeps a file reference and the classes that lay it out", () => {
    const kept =
      '<code data-path="src/a.ts" data-lines="12-30">src/<span class="nw">a.ts<span class="ln">:12-30</span></span></code><a href="b.md" data-path="b.md">b</a><h3><span class="dir">src/</span>a.ts</h3>';
    expect(clean(kept)).toBe(kept);
    expect(
      clean(
        '<code data-path="a.ts" data-lines="x" data-target="tab">a</code><span class="other">c</span><p data-path="a.ts">d</p>',
      ),
    ).toBe('<code data-path="a.ts">a</code><span>c</span><p>d</p>');
  });
});
