import mermaid from "mermaid";
import { beforeAll, describe, expect, it } from "vitest";

import {
  failureOf,
  type FaultDetail,
} from "~/features/reader/lib/mermaid/diagram-failure";

type Case = {
  name: string;
  lines: readonly string[];
  line: number | null;
  detail: FaultDetail;
};

const FLOW = [
  "flowchart LR",
  "  A --> B",
  "  B --> C",
  "  C --> D",
  "  D -->> E",
  "  E --> F",
];

const PIE = ["pie", '  "Cats" : 1', '  "Dogs" : x'];

const SOURCE = "flowchart LR\n  A --> B\n  B --> C";

const CASES: readonly Case[] = [
  {
    name: "a broken arrow on line 5 of a flowchart",
    lines: FLOW,
    line: 5,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "the same behind a frontmatter and the blank lines after it",
    lines: ["---", "title: Flow", "---", "", "", ...FLOW],
    line: 10,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "the same behind comments and a blank line",
    lines: ["%% The flow", "", "%% of a request", ...FLOW],
    line: 8,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "the same behind a one-line directive",
    lines: ['%%{init: {"theme": "forest"}}%%', ...FLOW],
    line: 6,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "the same behind a directive over three lines",
    lines: ["%%{init: {", '  "theme": "forest"', "}}%%", ...FLOW],
    line: 8,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "the same with a directive on the line of the diagram type",
    lines: ['%%{init: {"theme": "forest"}}%% flowchart LR', ...FLOW.slice(1)],
    line: 5,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "blank lines after a line ending with a brace",
    lines: ["flowchart LR", "  A{Start}", "", "", "  A --> B", "  B -->> C"],
    line: 6,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "a source with CRLF line ends",
    lines: [FLOW.join("\r\n")],
    line: 5,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "a bare %% line, which mermaid keeps",
    lines: ["flowchart LR", "%%", "  A --> B", "  B --> C", "  C -->> D"],
    line: 5,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "comments in the middle of the diagram",
    lines: [
      "flowchart LR",
      "  A --> B",
      "  %% then",
      "",
      "  %% and",
      "  B -->> C",
    ],
    line: 6,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "leading blank lines",
    lines: ["", "", "", ...FLOW],
    line: 8,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "a sequence with a broken message",
    lines: [
      "sequenceDiagram",
      "  Alice->>Bob: Hi",
      "  Bob-->>Alice: Hello",
      "  Alice-x>Bob what",
    ],
    line: 4,
    detail: { kind: "unexpected", text: ">" },
  },
  {
    name: "a sequence whose message stops at the end of its line",
    lines: ["sequenceDiagram", "  Alice->>Bob: Hi", "  Bob->>"],
    line: 3,
    detail: { kind: "line-ends-early" },
  },
  {
    name: "a pie with a syntax error behind a frontmatter",
    lines: ["---", "title: Pets", "---", ...PIE],
    line: 6,
    detail: { kind: "unexpected", text: "x" },
  },
  {
    name: "a pie with a lexical error behind a comment",
    lines: ["%% Pets", "pie", '  "Cats" : 1', '  "Dogs" § 2'],
    line: 4,
    detail: { kind: "unexpected", text: "§" },
  },
  {
    name: "a diagram that ends too early",
    lines: ["flowchart LR", "  A --> B", "  B -->"],
    line: 3,
    detail: { kind: "ends-early" },
  },
  {
    name: "a diagram that ends too early, then blank lines",
    lines: ["flowchart LR", "  A --> B", "  B -->", "", "", ""],
    line: 3,
    detail: { kind: "ends-early" },
  },
  {
    name: "text the lexer does not know",
    lines: ["flowchart LR", "  A --> B", "  \u0001"],
    line: 3,
    detail: { kind: "unrecognised" },
  },
  {
    name: "an unknown diagram type",
    lines: ["flowchat LR", "  A --> B"],
    line: null,
    detail: { kind: "unknown-type", type: "flowchat" },
  },
  {
    name: "an empty source",
    lines: [""],
    line: null,
    detail: { kind: "empty" },
  },
  {
    name: "a source made of comments",
    lines: ["%% Nothing", "%% to draw"],
    line: null,
    detail: { kind: "empty" },
  },
];

function jison(hash: object): Error {
  return Object.assign(new Error("Parse error on line 1:"), { hash });
}

beforeAll(() => {
  mermaid.initialize({ startOnLoad: false, suppressErrorRendering: true });
});

describe("on what mermaid really throws", () => {
  it.each(CASES)("finds $name", async ({ lines, line, detail }) => {
    const source = lines.join("\n");

    const error: unknown = await mermaid.parse(source).then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(failureOf(error, source)).toEqual({
      status: "failed",
      reason: "syntax",
      line,
      detail,
    });
  });
});

describe("on errors built by hand", () => {
  it("cites 24 characters of the text at most", () => {
    const failure = failureOf(
      jison({ text: "a".repeat(30), token: "TEXT", loc: { first_line: 2 } }),
      SOURCE,
    );

    expect(failure.detail).toEqual({
      kind: "unexpected",
      text: `${"a".repeat(24)}…`,
    });
  });

  it("says the first line of another error of mermaid, 120 characters at most", () => {
    const failure = failureOf(
      new Error(`${"b".repeat(130)}\nand more`),
      SOURCE,
    );

    expect(failure).toEqual({
      status: "failed",
      reason: "syntax",
      line: null,
      detail: { kind: "said", text: `${"b".repeat(120)}…` },
    });
  });

  it.each([
    ["something thrown that is not an error", "broken"],
    ["a type error, a bug inside mermaid", new TypeError("x is undefined")],
    ["a range error, a bug inside mermaid", new RangeError("too deep")],
    ["an error with no message", new Error("")],
  ])("has no detail for %s", (_name, thrown) => {
    expect(failureOf(thrown, SOURCE)).toEqual({
      status: "failed",
      reason: "syntax",
      line: null,
      detail: null,
    });
  });

  it.each([
    [
      "a parse error",
      "Parse error on line 1:\nA -- > B\n-----^\nExpecting 'AMP'",
    ],
    ["a lexical error", "Lexical error on line 3. Unrecognized text."],
  ])("keeps mermaid's own numbering out of %s with no hash", (_name, text) => {
    expect(failureOf(new Error(text), SOURCE)).toMatchObject({
      line: null,
      detail: null,
    });
  });

  it("marks the last line that holds text for a line beyond the source", () => {
    const failure = failureOf(
      jison({ text: "", token: "EOF", loc: { first_line: 40 } }),
      `${SOURCE}\n\n`,
    );

    expect(failure.line).toBe(3);
  });

  it.each([
    ["the token 1 with no text", { text: "", token: 1 }],
    ["the end of a structure", { text: "", token: "EOF_IN_STRUCT" }],
    ["the end of the text", { text: "x", token: "EOF" }],
  ])("says the diagram ends too early on %s", (_name, hash) => {
    const failure = failureOf(
      jison({ ...hash, loc: { first_line: 2 } }),
      SOURCE,
    );

    expect(failure).toMatchObject({
      line: 2,
      detail: { kind: "ends-early" },
    });
  });

  it("marks no line when its place is not a number", () => {
    const failure = failureOf(
      jison({ text: "x", token: "TEXT", loc: { first_line: "two" } }),
      SOURCE,
    );

    expect(failure).toMatchObject({
      line: null,
      detail: { kind: "unexpected", text: "x" },
    });
  });

  it("says nothing of a hash that is neither a syntax nor a lexical error", () => {
    const failure = failureOf(jison({ text: "x", token: "TEXT" }), SOURCE);

    expect(failure).toMatchObject({ line: null, detail: null });
  });

  it("says the first parse error of the parser of pies, without its place", () => {
    const failure = failureOf(
      new Error(
        "Parsing failed:  Parse error on line 2, column 9: Expecting token of type ':' but found `2`. Parse error on line 3, column 1: Expecting more.",
      ),
      SOURCE,
    );

    expect(failure).toMatchObject({
      line: 2,
      detail: {
        kind: "said",
        text: "Expecting token of type ':' but found `2`.",
      },
    });
  });

  it("says any other error of the parser of pies as it comes", () => {
    const failure = failureOf(
      new Error("Parsing failed: nothing known"),
      SOURCE,
    );

    expect(failure).toMatchObject({
      line: null,
      detail: { kind: "said", text: "Parsing failed: nothing known" },
    });
  });

  it("reads a diagram type mermaid could not load as any error", () => {
    const failure = failureOf(new Error("Diagram flow not found."), SOURCE);

    expect(failure).toMatchObject({
      line: null,
      detail: { kind: "said", text: "Diagram flow not found." },
    });
  });
});
