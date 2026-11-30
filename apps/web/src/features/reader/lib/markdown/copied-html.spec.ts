import { describe, expect, it } from "vitest";

import { copiedHtml } from "~/features/reader/lib/markdown/copied-html";

describe("copiedHtml", () => {
  it("renders Markdown as HTML, a diagram staying code", () => {
    const html = copiedHtml(
      "# Plan\n\nShip **it**.\n\n```mermaid\ngraph TD; A-->B\n```\n",
    );

    expect(html).toContain("<h1>Plan</h1>");
    expect(html).toContain("<strong>it</strong>");
    expect(html).toContain(
      '<pre><code class="language-mermaid">graph TD; A--&gt;B',
    );
  });

  it("leaves the front matter out, as the reader does", () => {
    const html = copiedHtml("---\ntitle: x\n---\n# Plan\n");

    expect(html).toBe("<h1>Plan</h1>\n");
  });

  it("reads callouts and task lists as the reader does, and keeps raw HTML as text", () => {
    const html = copiedHtml(
      "> [!NOTE]\n> Read me.\n\n- [x] done\n\n<b>x</b>\n",
    );

    expect(html).toContain("markdown-alert-note");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});
