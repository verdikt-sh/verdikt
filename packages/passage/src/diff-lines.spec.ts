import { expect, it } from "vitest";

import { diffLines } from "./diff-lines.js";

it("numbers a new file from 1, every line added", () => {
  expect(diffLines("+a\n+b")).toEqual({
    lines: [
      { kind: "added", before: null, after: 1, text: "+a" },
      { kind: "added", before: null, after: 2, text: "+b" },
    ],
    added: 2,
    removed: 0,
  });
});

it("numbers each side from its hunk, and counts a ~ line as added", () => {
  const diff = diffLines(
    "@@ -24,3 +24,4 @@ export\n   a\n-  b\n~  c\n+  d\n   e\n@@ -40 +41 @@\n f",
  );
  expect(
    diff.lines.map((line) => [line.kind, line.before, line.after]),
  ).toEqual([
    ["hunk", null, null],
    ["context", 24, 24],
    ["removed", 25, null],
    ["added", null, 25],
    ["added", null, 26],
    ["context", 26, 27],
    ["hunk", null, null],
    ["context", 40, 41],
  ]);
  expect([diff.added, diff.removed]).toEqual([2, 1]);
});

it("keeps the file names and the no-newline mark out of the counts", () => {
  const diff = diffLines(
    "--- a/x.ts\n+++ b/x.ts\n-old\n+new\n\\ No newline at end of file",
  );
  expect(diff.lines.map((line) => line.kind)).toEqual([
    "hunk",
    "hunk",
    "removed",
    "added",
    "hunk",
  ]);
  expect([diff.added, diff.removed]).toEqual([1, 1]);
});
