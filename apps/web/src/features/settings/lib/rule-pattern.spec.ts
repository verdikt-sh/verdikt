import { expect, it } from "vitest";

import {
  isRuleTaken,
  patternProblem,
  type TypedRule,
} from "~/features/settings/lib/rule-pattern";

it.each([
  ["", "empty"],
  ["  ", "empty"],
  ["/etc", { said: "Use a path inside the worktree." }],
  ["~/notes", { said: "Use a path inside the worktree." }],
  ["C:/notes", { said: "Use a path inside the worktree." }],
  ["apps/../..", { said: "“..” is not allowed." }],
  ["apps/.GIT/x", { said: "Verdikt never touches .git or .verdikt." }],
  [".verdikt", { said: "Verdikt never touches .git or .verdikt." }],
  [
    "**/*",
    { said: "This matches everything. Use a name, for example node_modules." },
  ],
  ["node_modules", null],
  ["*.log", null],
  ["apps/*/dist", null],
])("says what is wrong with %j", (pattern, problem) => {
  expect(patternProblem(pattern)).toEqual(problem);
});

it("knows a rule the scope already has, but not the one being edited", () => {
  const rule = {
    id: "one",
    pattern: "*.log",
    scope: "all",
    action: { type: "remove", unusedDays: 7 },
  } as const;
  const typed: TypedRule = {
    ...rule,
    id: null,
    pattern: " *.log ",
    action: { type: "remove", unusedDays: 30 },
  };

  expect(isRuleTaken([rule], typed)).toBe(true);
  expect(isRuleTaken([rule], { ...typed, id: "one" })).toBe(false);
  expect(isRuleTaken([rule], { ...typed, scope: "personal" })).toBe(false);
  expect(
    isRuleTaken([rule], { ...typed, action: { type: "never-send" } }),
  ).toBe(false);
});
