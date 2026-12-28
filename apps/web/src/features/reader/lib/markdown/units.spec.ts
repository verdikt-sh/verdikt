import type { DiffLine } from "@repo/passage/diff-lines";
import { markdownParser } from "@repo/passage/markdown-parser";
import { diffUnit, unitsOf } from "@repo/passage/units";
import { describe, expect, it } from "vitest";

import { parseDocument } from "~/features/reader/lib/markdown/parse-document";

const markdown = markdownParser();

function units(text: string) {
  return unitsOf(markdown.parse(text, {}));
}

function texts(text: string): string[] {
  return units(text).map((unit) => unit.text);
}

describe("unitsOf", () => {
  it("reads a paragraph as one block unit over its lines", () => {
    expect(
      units("Intro\n\nWe **limit** every `token`\nper [minute](x).\n"),
    ).toEqual([
      { kind: "block", text: "Intro", lines: [0, 1] },
      {
        kind: "block",
        text: "We limit every token per minute.",
        lines: [2, 4],
      },
    ]);
  });

  it("keeps escapes, raw html and emoji as shown, a no-break space as a space", () => {
    expect(texts("\\*not bold\\* <br> 🚦 a b\n")).toEqual([
      "*not bold* <br> 🚦 a b",
    ]);
  });

  it("breaks the text at a hard break and around an image", () => {
    expect(texts("one  \ntwo\n\nbefore ![alt](a.png) after\n")).toEqual([
      "one\ntwo",
      "before\nafter",
    ]);
  });

  it("reads a checkbox item without the box", () => {
    expect(units("- [x] Unit tests pass\n- [ ] Types\n")).toEqual([
      { kind: "list-item", text: "Unit tests pass", lines: [0, 1] },
      { kind: "list-item", text: "Types", lines: [1, 2] },
    ]);
  });

  it("gives each item of a nested tight list its own unit", () => {
    expect(texts("- first\n  - nested *one*\n  - two\n- last\n")).toEqual([
      "first",
      "nested one",
      "two",
      "last",
    ]);
  });

  it("joins the paragraphs of a tight item around its code block", () => {
    expect(
      units("- before\n  ```ts\n  const x = 1;\n  ```\n  after\n"),
    ).toEqual([
      { kind: "list-item", text: "before\nafter", lines: [0, 5] },
      { kind: "code", text: "const x = 1;", lines: [1, 4] },
    ]);
  });

  it("gives each paragraph of a loose item its own unit", () => {
    expect(units("1. one\n\n   more\n\n2. two\n")).toEqual([
      { kind: "list-item", text: "one", lines: [0, 1] },
      { kind: "list-item", text: "more", lines: [2, 3] },
      { kind: "list-item", text: "two", lines: [4, 5] },
    ]);
  });

  it("reads every cell on the line of its row, an empty cell as empty", () => {
    expect(units("| A | B |\n| --- | --- |\n| **x** | |\n")).toEqual([
      { kind: "table-cell", text: "A", lines: [0, 1] },
      { kind: "table-cell", text: "B", lines: [0, 1] },
      { kind: "table-cell", text: "x", lines: [2, 3] },
      { kind: "table-cell", text: "", lines: [2, 3] },
    ]);
  });

  it("keeps the leading spaces of code and drops its trailing blank lines", () => {
    expect(units("```text\n  a  b\n    c\n\n```\n\n    indented\n")).toEqual([
      { kind: "code", text: "  a  b\n    c", lines: [0, 5] },
      { kind: "code", text: "indented", lines: [6, 7] },
    ]);
  });

  it("reads the body of a callout without its title", () => {
    expect(texts("> [!NOTE]\n> Ready for review.\n")).toEqual([
      "Ready for review.",
    ]);
  });
});

describe("diffUnit", () => {
  it("reads the diff lines without their marks, hunks whole", () => {
    const diff: DiffLine[] = [
      { kind: "hunk", before: null, after: null, text: "@@ -1 +1 @@" },
      { kind: "removed", before: 1, after: null, text: "-  old();" },
      { kind: "added", before: null, after: 1, text: "+  next();" },
      { kind: "context", before: 2, after: 2, text: " end" },
    ];
    expect(diffUnit({ diff, lines: [4, 10] })).toEqual({
      kind: "change",
      text: "@@ -1 +1 @@\n  old();\n  next();\nend",
      lines: [4, 10],
    });
  });

  it("follows the heading and the notes of a change card", () => {
    const [card] = parseDocument(
      "## `src/a.ts`\n\nThe note.\n\n```diff\n+a\n```\n",
    ).blocks;
    expect(card?.units.map((unit) => [unit.kind, unit.text])).toEqual([
      ["block", "src/a.ts"],
      ["block", "The note."],
      ["change", "a"],
    ]);
  });
});
