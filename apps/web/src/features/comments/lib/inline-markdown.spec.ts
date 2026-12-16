import { expect, it } from "vitest";

import {
  type InlinePiece,
  inlinePieces,
  type SourcePiece,
  sourcePieces,
} from "~/features/comments/lib/inline-markdown";

it("reads inline code, bold and italic as a document does", () => {
  expect(
    inlinePieces("Check `ad_legal_notice_not_accepted`, **really** _now_"),
  ).toEqual([
    { kind: "text", text: "Check " },
    { kind: "code", text: "ad_legal_notice_not_accepted" },
    { kind: "text", text: ", " },
    { kind: "strong", children: [{ kind: "text", text: "really" }] },
    { kind: "text", text: " " },
    { kind: "em", children: [{ kind: "text", text: "now" }] },
  ]);
});

it("nests emphasis and keeps a struck word", () => {
  expect(inlinePieces("**bold `code`** ~~gone~~")).toEqual([
    {
      kind: "strong",
      children: [
        { kind: "text", text: "bold " },
        { kind: "code", text: "code" },
      ],
    },
    { kind: "text", text: " " },
    { kind: "del", children: [{ kind: "text", text: "gone" }] },
  ]);
});

it("links a web or mail address, written as a link or between angle brackets", () => {
  expect(
    inlinePieces("[the docs](https://example.com/a) or <mailto:a@b.c>"),
  ).toEqual([
    {
      kind: "link",
      href: "https://example.com/a",
      children: [{ kind: "text", text: "the docs" }],
    },
    { kind: "text", text: " or " },
    {
      kind: "link",
      href: "mailto:a@b.c",
      children: [{ kind: "text", text: "mailto:a@b.c" }],
    },
  ]);
});

it("keeps only the text of a link that leads nowhere outside the app", () => {
  expect(inlinePieces("[plan](./plan.md) [x](javascript:alert(1))")).toEqual([
    { kind: "text", text: "plan" },
    { kind: "text", text: " [x](javascript:alert(1))" },
  ]);
});

it("shows an image as its alt text and HTML as typed", () => {
  expect(
    inlinePieces("![a chart](https://example.com/c.png) <b>x</b>"),
  ).toEqual([
    { kind: "text", text: "a chart" },
    { kind: "text", text: " <b>x</b>" },
  ]);
});

it("keeps every line break and indent as typed", () => {
  expect(inlinePieces("first  \n\n  `second`\n- third")).toEqual([
    { kind: "text", text: "first  " },
    { kind: "text", text: "\n" },
    { kind: "text", text: "\n" },
    { kind: "text", text: "  " },
    { kind: "code", text: "second" },
    { kind: "text", text: "\n" },
    { kind: "text", text: "- third" },
  ]);
});

type Styled =
  | { kind: "text" | "marker"; text: string }
  | { kind: string; children: Styled[] };

function typed(pieces: readonly SourcePiece[]): string {
  return pieces
    .map((piece) => ("text" in piece ? piece.text : typed(piece.children)))
    .join("");
}

function styledText(pieces: readonly Styled[]): Styled[] {
  const styled: Styled[] = [];
  for (const piece of pieces) {
    const last = styled.at(-1);
    if (!("text" in piece)) {
      styled.push({ kind: piece.kind, children: styledText(piece.children) });
    } else if (
      piece.kind === "text" &&
      last?.kind === "text" &&
      "text" in last
    ) {
      last.text = `${last.text}${piece.text}`;
    } else if (piece.kind === "text") {
      styled.push({ kind: "text", text: piece.text });
    }
  }
  return styled;
}

function asStyled(piece: InlinePiece): Styled {
  if (piece.kind === "text") return piece;
  if (piece.kind === "code") {
    return { kind: "code", children: [{ kind: "text", text: piece.text }] };
  }
  return { kind: piece.kind, children: piece.children.map(asStyled) };
}

it("keeps the markers of the source where they were typed, each in the piece it opens and closes", () => {
  expect(
    sourcePieces(
      "Rename `sessionCount` to **activeSessions**, the _old_ ~~one~~ [docs](https://example.com/a)",
    ),
  ).toEqual([
    { kind: "text", text: "Rename " },
    {
      kind: "code",
      children: [
        { kind: "marker", text: "`" },
        { kind: "text", text: "sessionCount" },
        { kind: "marker", text: "`" },
      ],
    },
    { kind: "text", text: " to " },
    {
      kind: "strong",
      children: [
        { kind: "marker", text: "**" },
        { kind: "text", text: "activeSessions" },
        { kind: "marker", text: "**" },
      ],
    },
    { kind: "text", text: ", the " },
    {
      kind: "em",
      children: [
        { kind: "marker", text: "_" },
        { kind: "text", text: "old" },
        { kind: "marker", text: "_" },
      ],
    },
    { kind: "text", text: " " },
    {
      kind: "del",
      children: [
        { kind: "marker", text: "~~" },
        { kind: "text", text: "one" },
        { kind: "marker", text: "~~" },
      ],
    },
    { kind: "text", text: " " },
    {
      kind: "link",
      children: [
        { kind: "marker", text: "[" },
        { kind: "text", text: "docs" },
        { kind: "marker", text: "](https://example.com/a)" },
      ],
    },
  ]);
});

it("leaves unclosed Markdown as typed, unstyled", () => {
  expect(sourcePieces("**abc and `x")).toEqual([
    { kind: "text", text: "**abc and `x" },
  ]);
});

it("marks a link that leads nowhere outside the app, an image and an autolink without styling their markers away", () => {
  expect(
    sourcePieces(
      "[plan](./plan.md 'title') ![a chart](c.png) <https://a.b/%20c>",
    ),
  ).toEqual([
    { kind: "marker", text: "[" },
    { kind: "text", text: "plan" },
    { kind: "marker", text: "](./plan.md 'title')" },
    { kind: "text", text: " " },
    { kind: "marker", text: "![" },
    { kind: "text", text: "a chart" },
    { kind: "marker", text: "](c.png)" },
    { kind: "text", text: " " },
    {
      kind: "link",
      children: [
        { kind: "marker", text: "<" },
        { kind: "text", text: "https://a.b/%20c" },
        { kind: "marker", text: ">" },
      ],
    },
  ]);
});

it.each([
  "plain words",
  "first  \n\n  `second`\n- third",
  "an escaped \\*star\\* and &amp; an entity &nope;",
  "`` a ` b `` and ```` ` ```` and `` `x` ``",
  "***both*** **_nested `code`_** __under__ *one*",
  '[x](javascript:alert(1)) [y]( <https://a.b> "t" ) [z]()',
  "<mailto:a@b.c> <not a link> <b>x</b> ~~~three~~~",
  "a\tline\twith tabs \\\n",
  "a\0nul and a\rcarriage return",
  "**unclosed _mixed `code",
  'a -- dash, "quotes" and a bare https://example.com/x',
])("keeps every character of %j as typed", (body) => {
  expect(typed(sourcePieces(body))).toBe(body);
});

it.each([
  "Check `ad_legal_notice_not_accepted`, **really** _now_",
  "**bold `code`** ~~gone~~ ***both***",
  "[the docs](https://example.com/a) or <mailto:a@b.c>",
  "[plan](./plan.md) [x](javascript:alert(1)) ![a chart](c.png)",
  "**abc `x _y",
  "line one\n**line** two",
  'a -- dash, "quotes" and a bare https://example.com/x',
])("styles in %j the same things as the posted comment", (body) => {
  expect(styledText(sourcePieces(body))).toEqual(
    styledText(inlinePieces(body).map(asStyled)),
  );
});

it("shows an escape, an entity and padded code as the posted comment reads them, while the field keeps their source", () => {
  const body = "\\*not bold\\* &amp; ` x `";

  expect(inlinePieces(body)).toEqual([
    { kind: "text", text: "*not bold* & " },
    { kind: "code", text: "x" },
  ]);
  expect(typed(sourcePieces(body))).toBe(body);
});
