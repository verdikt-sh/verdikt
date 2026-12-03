import { expect, it } from "vitest";

import { inlinePieces } from "~/features/comments/lib/inline-markdown";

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
