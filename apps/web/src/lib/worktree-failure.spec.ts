import { expect, it } from "vitest";

import { worktreeFailureMessage } from "~/lib/worktree-failure";

it.each([
  ["repo-missing", "WORKTREE.REPO_MISSING"],
  ["base-missing", "WORKTREE.BASE_MISSING"],
  ["branch-unavailable", "WORKTREE.BRANCH_UNAVAILABLE"],
  ["path-taken", "WORKTREE.PATH_TAKEN"],
  ["timed-out", "WORKTREE.TIMED_OUT"],
  ["interrupted", "WORKTREE.INTERRUPTED"],
  ["never-made", "WORKTREE.NEVER_MADE"],
  ["git-missing", "GIT.MISSING"],
  ["git-too-old", "GIT.TOO_OLD"],
  ["unknown", "WORKTREE.NOT_CREATED"],
  [null, "WORKTREE.NOT_CREATED"],
] as const)("says why a worktree failed with %s", (failure, code) => {
  expect(worktreeFailureMessage(failure)).toBe(code);
});
