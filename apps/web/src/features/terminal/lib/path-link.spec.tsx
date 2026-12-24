import { expect, it } from "vitest";

import { pathsIn } from "~/features/terminal/lib/path-link";

const ROOT = "/Users/me/Verdikt/fix-login";

it("finds a path relative to the worktree, with where it is written", () => {
  expect(pathsIn("error in src/a.ts here", ROOT)).toEqual([
    {
      start: 9,
      end: 17,
      written: "src/a.ts",
      target: { path: "src/a.ts", line: null, column: null },
    },
  ]);
});

it.each([
  ["src/a.ts:12", { line: 12, column: null }],
  ["src/a.ts:12:5", { line: 12, column: 5 }],
  ["src/a.ts(12,5)", { line: 12, column: 5 }],
  ["src/a.ts(12, 5)", { line: 12, column: 5 }],
  ["src/a.ts(12)", { line: 12, column: null }],
])(
  "reads the line and column of %s, and links them with the path",
  (written, at) => {
    expect(pathsIn(`at ${written}`, ROOT)).toEqual([
      {
        start: 3,
        end: 3 + written.length,
        written,
        target: { path: "src/a.ts", ...at },
      },
    ]);
  },
);

it("links a path that starts with ./, a hidden file and a path written in quotes", () => {
  expect(
    pathsIn(
      `./src/a.ts and "config/.env" or 'apps/web/vite.config.ts'`,
      ROOT,
    ).map(({ target }) => target.path),
  ).toEqual(["./src/a.ts", "config/.env", "apps/web/vite.config.ts"]);
});

it("links an absolute path under the worktree, and none elsewhere", () => {
  expect(
    pathsIn(
      `${ROOT}/src/a.ts:3 ${ROOT}-other/b.ts /etc/hosts /tmp/c.ts ~/notes/d.md`,
      ROOT,
    ).map(({ target }) => target),
  ).toEqual([{ path: `${ROOT}/src/a.ts`, line: 3, column: null }]);
});

it("accepts a worktree root written with a trailing slash", () => {
  expect(pathsIn(`${ROOT}/src/a.ts`, `${ROOT}/`)).toHaveLength(1);
});

it("links no path whose .. leave the worktree", () => {
  expect(
    pathsIn(
      `../other/a.ts src/../../b.ts ${ROOT}/../c.ts src/../d.ts`,
      ROOT,
    ).map(({ target }) => target.path),
  ).toEqual(["src/../d.ts"]);
});

it("leaves the punctuation that ends a sentence out of the link", () => {
  expect(
    pathsIn(
      "see src/a.ts. Then (src/b.ts), src/c.ts:4: and src/d.ts;",
      ROOT,
    ).map(({ written }) => written),
  ).toEqual(["src/a.ts", "src/b.ts", "src/c.ts:4", "src/d.ts"]);
});

it.each([
  "and/or",
  "feat/ma-branche",
  "11/18/2026",
  "console.log",
  "v1.2.3",
  "release/1.2",
  "src/",
  "https://example.com/src/a.ts",
  "file:src/a.ts",
])("links nothing in %s", (text) => {
  expect(pathsIn(text, ROOT)).toEqual([]);
});

it.each([
  "https://x.com/a?src/a.ts",
  "https://x.com/a?f=src/a.ts",
  "https://x.com/a#src/a.ts",
  "https://x.com/a(b)?f=src/a.ts",
  "(https://x.com/a(src/a.ts))",
  "git+ssh://x.com/o/r?path=src/a.ts",
])("links no path inside the address %s", (text) => {
  expect(pathsIn(`see ${text} now`, ROOT)).toEqual([]);
});

it("links a path written after an address, once a space ends it", () => {
  expect(
    pathsIn("https://x.com/a?f=1 src/a.ts", ROOT).map(({ written }) => written),
  ).toEqual(["src/a.ts"]);
});
