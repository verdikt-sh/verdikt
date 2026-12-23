import type { WorktreeFailure } from "@repo/sdk";

import type { MessageCode } from "~/lib/messages";

const FAILURE_MESSAGES: Readonly<Record<WorktreeFailure, MessageCode>> = {
  "repo-missing": "WORKTREE.REPO_MISSING",
  "base-missing": "WORKTREE.BASE_MISSING",
  "branch-unavailable": "WORKTREE.BRANCH_UNAVAILABLE",
  "path-taken": "WORKTREE.PATH_TAKEN",
  "timed-out": "WORKTREE.TIMED_OUT",
  "git-missing": "GIT.MISSING",
  "git-too-old": "GIT.TOO_OLD",
  interrupted: "WORKTREE.INTERRUPTED",
  "never-made": "WORKTREE.NEVER_MADE",
  unknown: "WORKTREE.NOT_CREATED",
};

export function worktreeFailureMessage(
  failure: WorktreeFailure | null,
): MessageCode {
  return failure === null ? "WORKTREE.NOT_CREATED" : FAILURE_MESSAGES[failure];
}
