import { diffLines } from "@repo/passage/diff-lines";
import { expect, it } from "vitest";

import {
  diffPrograms,
  openingLine,
} from "~/features/reader/lib/markdown/diff-programs";

it("opens a diff with a hunk at its first line that the new file keeps", () => {
  expect(
    openingLine(
      diffLines("--- a/x\n+++ b/x\n@@ -12,2 +14,3 @@\n-a\n+b\n c").lines,
    ),
  ).toEqual({ from: 14, to: 14 });
});

it("opens a diff without a hunk at no line", () => {
  expect(openingLine(diffLines("+a\n+b").lines)).toBeNull();
  expect(openingLine(diffLines("@@ -3 +0,0 @@\n-a").lines)).toBeNull();
});

it("splits a diff into the old and the new file, each line pointing to its own", () => {
  const { lines } = diffLines(
    [
      "@@ -1,3 +1,3 @@",
      " const a = 1;",
      "-/* old",
      "+const b = 2;",
      " const c = 3;",
      "\\ No newline at end of file",
    ].join("\n"),
  );
  expect(diffPrograms(lines)).toEqual({
    before: "const a = 1;\n/* old\nconst c = 3;",
    after: "const a = 1;\nconst b = 2;\nconst c = 3;",
    rows: [
      null,
      { side: "after", line: 0 },
      { side: "before", line: 1 },
      { side: "after", line: 1 },
      { side: "after", line: 2 },
      null,
    ],
  });
});

it("gives a diff without lines two empty files", () => {
  expect(diffPrograms([])).toEqual({ before: "", after: "", rows: [] });
});
