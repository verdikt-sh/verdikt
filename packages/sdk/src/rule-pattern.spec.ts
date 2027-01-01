import { expect, it } from "vitest";

import { patternRefusalOf } from "./rule-pattern.js";

it.each(["node_modules", "*.log", "apps/*/dist", "**/target", ".cache", "a"])(
  "takes %s",
  (pattern) => {
    expect(patternRefusalOf(pattern)).toBeNull();
  },
);

it.each([
  { pattern: "", refusal: "empty" },
  { pattern: "  ", refusal: "empty" },
  { pattern: "*", refusal: "only-wildcards" },
  { pattern: "**", refusal: "only-wildcards" },
  { pattern: "**/*", refusal: "only-wildcards" },
  { pattern: "*.*", refusal: "only-wildcards" },
  { pattern: "./", refusal: "only-wildcards" },
  { pattern: "/etc", refusal: "absolute" },
  { pattern: "~/work", refusal: "absolute" },
  { pattern: "C:\\work", refusal: "absolute" },
  { pattern: "../other", refusal: "leaves-the-worktree" },
  { pattern: "apps/../..", refusal: "leaves-the-worktree" },
  { pattern: ".git", refusal: "protected-folder" },
  { pattern: "sub/.GIT/objects", refusal: "protected-folder" },
  { pattern: ".verdikt/flows", refusal: "protected-folder" },
])("refuses $pattern: $refusal", ({ pattern, refusal }) => {
  expect(patternRefusalOf(pattern)).toBe(refusal);
});
