const RESTORE_STEPS = ["worktree", "documents", "launch", "resume"] as const;

export type RestoreStep = (typeof RESTORE_STEPS)[number];

export function isRestoreStep(value: string): value is RestoreStep {
  return RESTORE_STEPS.some((step) => step === value);
}

const RESTORE_KINDS = ["task", "worktree", "new-worktree"] as const;

export type RestoreKind = (typeof RESTORE_KINDS)[number];

export function isRestoreKind(value: string): value is RestoreKind {
  return RESTORE_KINDS.some((kind) => kind === value);
}

const RESTORE_FAILURE_CAUSES = [
  "path-occupied",
  "branch-elsewhere",
  "branch-missing",
  "branch-unavailable",
  "locked-by-other",
  "repo-missing",
  "base-missing",
  "git-missing",
  "git-too-old",
  "timed-out",
  "uncommitted-not-put-back",
  "documents-on-server",
  "flow-not-back",
  "interrupted",
  "unknown",
] as const;

export type RestoreFailureCause = (typeof RESTORE_FAILURE_CAUSES)[number];

export function isRestoreFailureCause(
  value: string,
): value is RestoreFailureCause {
  return RESTORE_FAILURE_CAUSES.some((cause) => cause === value);
}

export interface RestoreFailure {
  cause: RestoreFailureCause;
  detail: string | null;
}
