import type { DocumentHead } from "@repo/core/modules/document/domain/document/document.types";
import { DocumentListDomainService } from "@repo/core/modules/document/domain/services/document-list/document-list.domain-service";
import { documentKindOf } from "@repo/server-contract/document-path";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-10T08:00:00.000Z");

function file(name: string, head: string): DocumentHead {
  return {
    kind: documentKindOf(name) ?? "other-file",
    name,
    path: `.verdikt/tasks/fix/${name}`,
    head,
    modifiedAt: AT,
    initialPrompt: false,
  };
}

describe("DocumentListDomainService", () => {
  const list = new DocumentListDomainService();

  function read(name: string, head: string) {
    const [document] = list.of([file(name, head)]);
    return { title: document?.title, excerpt: document?.excerpt };
  }

  function readPrompt(head: string) {
    const [document] = list.of([
      { ...file("task.md", head), initialPrompt: true },
    ]);
    return document;
  }

  it("asks for the first 4096 bytes of each file", () => {
    expect(list.headBytes).toBe(4096);
  });

  describe("a Markdown document", () => {
    it("is titled by its first heading, and its excerpt is the text after it, without marks", () => {
      expect(
        read(
          "plan.md",
          [
            "Some words before",
            "",
            "## The **rate** limit plan ##",
            "",
            "> We keep a _token_ bucket per [key](https://example.com).",
            "",
            "- one `item`",
            "1. two ![chart](chart.png)",
            "- [x] done",
            "",
            "---",
            "### Next",
          ].join("\n"),
        ),
      ).toEqual({
        title: "The rate limit plan",
        excerpt: "We keep a token bucket per key. one item two chart done Next",
      });
    });

    it.each([
      {
        table: "a table with its outer pipes",
        source:
          "# Stores\n\nWe compared two.\n\n| # | Store | **Cost** |\n|---|:-----|-----:|\n| 1 | [Redis](https://redis.io) | 3 \\| 4 |\n| 2 | Memory | |\n\nMemory wins.",
        excerpt:
          "We compared two. # · Store · Cost · 1 · Redis · 3 | 4 · 2 · Memory Memory wins.",
      },
      {
        table: "a table without its outer pipes",
        source: "# Stores\r\nStore | Cost\r\n--- | ---\r\nRedis | 3",
        excerpt: "Store · Cost · Redis · 3",
      },
      {
        table: "a quoted table",
        source: "# Stores\n> | Store |\n> |---|\n> | Redis |",
        excerpt: "Store · Redis",
      },
      {
        table: "a pipe outside a table",
        source: "# Stores\nRun `ls | wc` first.",
        excerpt: "Run ls | wc first.",
      },
      {
        table: "a table in a code block",
        source: "# Stores\n```\n| a |\n|---|\n```\nAfter",
        excerpt: "After",
      },
    ])("reads the cells of $table as text", ({ source, excerpt }) => {
      expect(read("notes.md", source)).toEqual({ title: "Stores", excerpt });
    });

    it("is titled by its file name when it has no heading, and its excerpt starts at the top", () => {
      expect(read("notes.md", "Just a thought,\nover two lines.")).toEqual({
        title: "notes.md",
        excerpt: "Just a thought, over two lines.",
      });
    });

    it("skips its front matter and its code blocks", () => {
      expect(
        read(
          "research.md",
          [
            "---",
            "title: not this one",
            "---",
            "```md",
            "# Not a heading",
            "```",
            "# Research",
            "Redis or memory.",
            "~~~",
            "const x = 1;",
            "~~~",
            "Memory wins.",
          ].join("\n"),
        ),
      ).toEqual({
        title: "Research",
        excerpt: "Redis or memory. Memory wins.",
      });
    });

    it("has nothing to show when its head is all front matter", () => {
      expect(read("long.md", "---\ntitle: cut before the end")).toEqual({
        title: "long.md",
        excerpt: "",
      });
    });

    it.each([
      ["a blank line", "---\n\n# Plan\n\nText"],
      ["a heading", "---\n# Plan\nText"],
      ["a blank line, with Windows line ends", "---\r\n\r\n# Plan\r\nText"],
    ])("starts with a rule when %s follows its first dashes", (_name, head) => {
      expect(read("plan.md", head)).toEqual({ title: "Plan", excerpt: "Text" });
    });

    it("keeps an empty heading out of its title", () => {
      expect(read("empty.md", "#\n# Real title\nBody")).toEqual({
        title: "Real title",
        excerpt: "Body",
      });
    });
  });

  describe("the code blocks of a Markdown document", () => {
    it("end only at a fence of the same mark, at least as long as the one that opened them", () => {
      expect(
        read(
          "howto.md",
          [
            "````md",
            "```sh",
            "# Not a heading",
            "```",
            "# Not one either",
            "~~~",
            "````",
            "# How to",
            "~~~",
            "```",
            "~~~~",
            "Read on.",
          ].join("\n"),
        ),
      ).toEqual({ title: "How to", excerpt: "Read on." });
    });

    it("do not end at a fence that names a language, nor start at code within a line", () => {
      expect(
        read(
          "howto.md",
          [
            "```run``` it",
            "# How to",
            "```",
            "```js",
            "x",
            "```",
            "Done.",
          ].join("\n"),
        ),
      ).toEqual({ title: "How to", excerpt: "Done." });
    });
  });

  describe("the marks of a Markdown document", () => {
    it.each([
      ["#hashtag", "plan.md"],
      ["see # this", "plan.md"],
      ["    # indented code", "plan.md"],
      ["####### seven", "plan.md"],
      ["   ###### six ##", "six"],
    ])("give %j the title %j", (head, title) => {
      expect(read("plan.md", head).title).toBe(title);
    });

    it("leave the text around a rule, dashes within a line and an image without a name", () => {
      expect(
        read(
          "plan.md",
          [
            "# Plan",
            "a --- b",
            "--- not a rule",
            "---",
            "title: shown",
            "---",
            "+ added",
            "2) second",
            "![](chart.png)end",
            "snake_case_name and 2 * 3 * 4",
          ].join("\n"),
        ).excerpt,
      ).toBe(
        "a --- b --- not a rule title: shown added second end snake_case_name and 2 * 3 * 4",
      );
    });

    it.each([
      ["# Latency < 2 ms", "Latency < 2 ms"],
      ["# a <- b <3", "a <- b <3"],
      ["# if a <b then c", "if a <b then c"],
      ["# A <br/>break <!-- note --> here</p>", "A break here"],
      ['# A <a href="b.md">link</a>', "A link"],
      ["# `Array<string>` and `__init__`", "Array<string> and __init__"],
      ["# ``a`b`` and *`_x_`* `", "a`b and _x_ `"],
      ["# [`a[0]`](a.md) of <https://a.dev/x>", "a[0] of https://a.dev/x"],
      ["# Write to <ada@acme.dev>", "Write to ada@acme.dev"],
    ])("give %j the title %j, code and signs kept", (head, title) => {
      expect(read("plan.md", head).title).toBe(title);
    });

    it("leave out a tag that goes on to the next line, but its attributes there", () => {
      expect(read("plan.md", 'Before <img src="a.png"\nafter').excerpt).toBe(
        "Before after",
      );
    });

    it("show the text after its front matter, not the front matter", () => {
      expect(
        read("plan.md", "---\ntitle: hidden\n---\nThe body.").excerpt,
      ).toBe("The body.");
    });
  });

  describe("an HTML document", () => {
    it("is titled by a <title>, else an <h1>, written with attributes over several lines", () => {
      expect(
        read(
          "page.html",
          '<title lang="en">\nThe\npage</title><h1 id="top">\nTop\n</h1><p>Text</p>',
        ),
      ).toEqual({ title: "The page", excerpt: "Top Text" });
      expect(
        read("page.html", '<h1 id="top">\nTop\n</h1><p>Text</p><h1>Next</h1>'),
      ).toEqual({ title: "Top", excerpt: "Text Next" });
      expect(read("page.html", "<title> </title><h1></h1><p>Text</p>")).toEqual(
        { title: "page.html", excerpt: "Text" },
      );
    });

    it("keeps apart the words that tags, a comment or a script separate", () => {
      expect(
        read(
          "page.html",
          "<p>one</p><p>two</p>three<!-- - -->four<script>x</script>five",
        ).excerpt,
      ).toBe("one two three four five");
    });

    it.each([
      ["&gt;&QUOT;&apos;", ">\"'"],
      ["&mdash;&ndash;&hellip;", "—–…"],
      ["&lsquo;&rsquo;&ldquo;&rdquo;", "‘’“”"],
      ["&#65;&#x42;&#X43;", "ABC"],
      ["&#x10FFFF;", "\u{10FFFF}"],
      ["&#0;&#x110000;&#x;", "&#0;&#x110000;&#x;"],
    ])("reads %s as %j", (entities, text) => {
      expect(read("page.html", `<p>${entities}</p>`).excerpt).toBe(text);
    });

    it("is titled by its <title>, and its excerpt is the text of its body", () => {
      expect(
        read(
          "redis-vs-memory.html",
          [
            "<!doctype html><html><head><title>Redis &amp; memory</title>",
            "<style>body { color: red; }</style></head>",
            "<body><!-- a note --><h1>Redis &amp; memory</h1>",
            "<p>Latency &lt; 2&nbsp;ms, &#8220;fast&#x201D;.</p>",
            "<script>alert(1)</script></body></html>",
          ].join("\n"),
        ),
      ).toEqual({
        title: "Redis & memory",
        excerpt: "Latency < 2 ms, “fast”.",
      });
    });

    it("keeps a sign that opens no tag", () => {
      expect(
        read("page.html", "<h1>a < b</h1><p>I <3 it, a<b>B</b> <- c</p>"),
      ).toEqual({ title: "a < b", excerpt: "I <3 it, a B <- c" });
    });

    it.each([
      ["<title>Plan</title><p>Planning ahead</p>", "Planning ahead"],
      ["<title>Plan</title><p>Plan the work</p>", "Plan the work"],
      ["<title>Plan</title><h1>Plan</h1><p>Plan it</p>", "Plan it"],
      ["<title>The plan</title><h1>The <b>plan</b></h1>Go", "Go"],
      ["<title>Plan</title><p>Go</p><h1>Plan</h1>", "Go Plan"],
    ])("skips its title in %s only where it stands alone", (head, excerpt) => {
      expect(read("page.html", head)).toMatchObject({ excerpt });
    });

    it("is titled by its first <h1> when it has no <title>", () => {
      expect(
        read("benchmark.html", "<body><h1>Benchmark</h1><p>Results</p></body>"),
      ).toEqual({ title: "Benchmark", excerpt: "Results" });
    });

    it("is titled by its file name when it has neither", () => {
      expect(read("page.html", "<p>Only &unknown; text</p>")).toEqual({
        title: "page.html",
        excerpt: "Only &unknown; text",
      });
    });

    it("leaves out a tag, a script or a comment its head cuts in the middle", () => {
      expect(read("cut.html", "<p>Before</p><a hre")).toEqual({
        title: "cut.html",
        excerpt: "Before",
      });
      expect(read("cut.html", "<p>Before</p><script>let x")).toEqual({
        title: "cut.html",
        excerpt: "Before",
      });
      expect(read("cut.html", "<p>Before</p><!-- unfinished")).toEqual({
        title: "cut.html",
        excerpt: "Before",
      });
    });
  });

  it("cuts a title at 120 characters and an excerpt at 300", () => {
    const [document] = list.of([
      file("long.md", `# ${"t".repeat(130)}\n${"word ".repeat(100)}`),
    ]);

    expect(document?.title).toBe("t".repeat(120));
    expect(document?.excerpt).toHaveLength(299);
  });

  it("gives each document the kind of its file", () => {
    expect(
      list
        .of([
          file("a.MD", ""),
          file("b.Html", ""),
          file("c.PNG", ""),
          file("d.pdf", ""),
          file("e.zip", ""),
          file("f.htm", ""),
        ])
        .map((document) => [document.name, document.kind]),
    ).toEqual([
      ["a.MD", "markdown"],
      ["b.Html", "html"],
      ["c.PNG", "image"],
      ["d.pdf", "pdf"],
      ["e.zip", "other-file"],
      ["f.htm", "other-file"],
    ]);
  });

  it("titles an image, a PDF or another file by its file name, with no excerpt", () => {
    expect(read("shot.png", "\u0089PNG binary # Heading")).toEqual({
      title: "shot.png",
      excerpt: "",
    });
    expect(read("report.pdf", "%PDF-1.7 <title>No</title>")).toEqual({
      title: "report.pdf",
      excerpt: "",
    });
    expect(read("notes.txt", "# Not a heading")).toEqual({
      title: "notes.txt",
      excerpt: "",
    });
  });

  it("reads one content as the list reads it", () => {
    const head = "# Plan\n\nShip the **sync**.\n";
    const [listed] = list.of([file("plan.md", head)]);

    expect(
      list.reading({
        kind: "markdown",
        name: "plan.md",
        head,
        initialPrompt: false,
      }),
    ).toEqual({
      kind: listed?.kind,
      title: listed?.title,
      excerpt: listed?.excerpt,
    });
    expect(
      list.reading({
        kind: "markdown",
        name: "notes.md",
        head: "",
        initialPrompt: false,
      }),
    ).toEqual({ kind: "markdown", title: "notes.md", excerpt: "" });
  });

  describe("the initial prompt", () => {
    it("is titled by its first line, like its task, and its excerpt is the rest", () => {
      expect(
        readPrompt("\nRate limit the public API\n\nUse a token **bucket**."),
      ).toEqual({
        name: "task.md",
        path: ".verdikt/tasks/fix/task.md",
        kind: "markdown",
        title: "Rate limit the public API",
        excerpt: "Use a token bucket.",
        modifiedAt: AT,
        initialPrompt: true,
      });
    });

    it("is not listed when it holds the name of a flow alone", () => {
      expect(readPrompt("/t08-approval\n")).toBeUndefined();
      expect(readPrompt("/ship add a rate limit")?.title).toBe(
        "/ship add a rate limit",
      );
      expect(read("notes.md", "/t08-approval").title).toBe("notes.md");
    });

    it("keeps in its excerpt what a first line longer than a title leaves", () => {
      const document = readPrompt(`${"t".repeat(125)}\nmore`);

      expect(document?.title).toBe("t".repeat(120));
      expect(document?.excerpt).toBe("ttttt more");
    });

    it("is titled by its first heading when it has one", () => {
      expect(readPrompt("# Plan\n\nRate limit")?.title).toBe("Plan");
    });

    it("has neither title nor excerpt to show when it is empty", () => {
      expect(readPrompt("")).toMatchObject({ title: "task.md", excerpt: "" });
    });
  });

  it("puts documents written together in the order of their names, however they come", () => {
    const names = ["d.md", "b.md", "a.md", "c.md", "b.md"];

    for (const files of [names, names.toReversed()]) {
      expect(
        list.of(files.map((name) => file(name, ""))).map(({ name }) => name),
      ).toEqual(["a.md", "b.md", "b.md", "c.md", "d.md"]);
    }
  });

  it("puts the most recently written first, the initial prompt like any other, then by name", () => {
    const older = new Date("2026-11-01T08:00:00.000Z");
    const between = new Date("2026-11-06T08:00:00.000Z");
    const newer = new Date("2026-11-12T08:00:00.000Z");

    expect(
      list
        .of([
          { ...file("b.md", ""), modifiedAt: older },
          { ...file("task.md", ""), modifiedAt: between, initialPrompt: true },
          { ...file("z.md", ""), modifiedAt: newer },
          { ...file("a.md", ""), modifiedAt: older },
        ])
        .map((document) => document.name),
    ).toEqual(["z.md", "task.md", "a.md", "b.md"]);
  });
});
