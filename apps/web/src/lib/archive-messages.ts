export type ArchiveCode =
  | "ARCHIVED.NOT_LOADED"
  | "TASK.ARCHIVED"
  | "TASK.CHECKOUT_ARCHIVED"
  | "TASK.ARCHIVE_INCOMPLETE"
  | "TASK.CHECKOUT_ARCHIVE_INCOMPLETE"
  | "TASK.NOT_ARCHIVED"
  | "SESSION.ARCHIVED"
  | "SESSION.NOT_ARCHIVED"
  | "SESSION.RESTORED"
  | "TASK.RESTORED"
  | "TASK.CHECKOUT_RESTORED"
  | "TASK.RESTORED_OVER"
  | "TASK.RESTORE_INCOMPLETE"
  | "RESTORE.BRANCH_ELSEWHERE"
  | "RESTORE.BRANCH_MISSING"
  | "RESTORE.BRANCH_MISSING_KEPT"
  | "RESTORE.LOCKED_BY_OTHER"
  | "RESTORE.UNCOMMITTED_NOT_PUT_BACK"
  | "RESTORE.FLOW_NOT_BACK"
  | "RESTORE.INTERRUPTED"
  | "RESTORE.UNKNOWN"
  | "RESTORE.CHECKOUT_UNKNOWN"
  | "RESTORE.TASK"
  | "RESTORE.CHECKOUT_TASK"
  | "RESTORE.WORKTREE"
  | "RESTORE.NEW_WORKTREE"
  | "WORKTREE.NEVER_MADE"
  | "WORKTREE.MISSING"
  | "WORKTREE.MISSING_STATE"
  | "WORKTREE.MISSING_NOTE"
  | "WORKTREE.MISSING_BRANCH"
  | "WORKTREE.MISSING_BRANCH_NOTE"
  | "WORKTREE.PATH_NOT_FOUND"
  | "WORKTREE.BRANCH_KEPT"
  | "WORKTREE.BRANCH_DELETED"
  | "WORKTREE.RESTORE"
  | "WORKTREE.NEW_FROM_BASE";

export const ARCHIVE_MESSAGES = {
  "ARCHIVED.NOT_LOADED": { text: "Archived tasks could not be loaded." },
  "TASK.ARCHIVED": {
    text: "Task archived",
    detail: "{title} · the branch is kept",
    action: "Undo",
  },
  "TASK.CHECKOUT_ARCHIVED": {
    text: "Task archived",
    detail: "{title} · your checkout is unchanged",
    action: "Undo",
  },
  "TASK.ARCHIVE_INCOMPLETE": {
    text: "Task archived, but its worktree could not be deleted",
    detail: "Verdikt tries again at the next start.",
  },
  "TASK.CHECKOUT_ARCHIVE_INCOMPLETE": {
    text: "Task archived, but its cleanup did not finish",
    detail: "Verdikt tries again at the next start.",
  },
  "TASK.NOT_ARCHIVED": {
    text: "Couldn't archive the task",
    detail: "{title} · try again in a moment.",
    action: "Try again",
  },
  "SESSION.ARCHIVED": {
    text: "Session archived",
    detail: "{title}",
    action: "Undo",
  },
  "SESSION.NOT_ARCHIVED": {
    text: "Couldn't archive the session",
    detail: "{title} · try again in a moment.",
    action: "Try again",
  },
  "SESSION.RESTORED": {
    text: "Session restored",
    detail: "{title} · back under {task}",
  },
  "TASK.RESTORED": { text: "Task restored", detail: "Worktree back at {path}" },
  "TASK.CHECKOUT_RESTORED": {
    text: "Task restored",
    detail: "It works in your checkout, as before",
  },
  "TASK.RESTORED_OVER": {
    text: "Your uncommitted changes replaced another version",
    detail:
      "{title} · {files}. The other version is kept in commit {commit}: run git show {commit} in the worktree to see it.",
  },
  "TASK.RESTORE_INCOMPLETE": {
    text: "The task could not be restored",
    detail: "It stopped at: {step}",
  },
  "RESTORE.BRANCH_ELSEWHERE": {
    text: "Its branch is checked out at {path}.",
  },
  "RESTORE.BRANCH_MISSING": {
    text: "Its branch no longer exists in the repository.",
  },
  "RESTORE.BRANCH_MISSING_KEPT": {
    text: "Its branch no longer exists in the repository. The uncommitted files are kept in commit {commit}. To get them back, run git branch {branch} {commit}^ in the repository, then try again.",
  },
  "RESTORE.LOCKED_BY_OTHER": {
    text: "Another Git process holds the repository.",
  },
  "RESTORE.UNCOMMITTED_NOT_PUT_BACK": {
    text: "Its uncommitted files could not be put back. They are still kept.",
  },
  "RESTORE.FLOW_NOT_BACK": {
    text: "Its flow could not come back. What it kept is still there.",
  },
  "RESTORE.INTERRUPTED": {
    text: "Verdikt stopped before this step finished.",
  },
  "RESTORE.UNKNOWN": { text: "Git refused to recreate the worktree." },
  "RESTORE.CHECKOUT_UNKNOWN": { text: "This step could not finish." },
  "RESTORE.TASK": {
    text: "Restoring the task",
    detail:
      "The same path as before, so the paths quoted in the conversation stay valid.",
  },
  "RESTORE.CHECKOUT_TASK": {
    text: "Restoring the task",
    detail: "It works in your checkout, which is kept as it is.",
  },
  "RESTORE.WORKTREE": {
    text: "Restoring the worktree",
    detail:
      "The same path as before, so the paths quoted in the conversation stay valid.",
  },
  "RESTORE.NEW_WORKTREE": {
    text: "Starting from {base}",
    detail:
      "A new worktree at the same path. The documents and the conversation are kept.",
  },
  "WORKTREE.NEVER_MADE": {
    text: "Verdikt stopped before it made the worktree of this task. Archive it and start a new one.",
  },
  "WORKTREE.MISSING": {
    text: "The worktree of this task is missing",
    detail:
      "The folder was deleted or moved outside Verdikt. Restore recreates it at the same path from its branch, puts the documents back, runs {launch} and resumes the conversation.",
  },
  "WORKTREE.MISSING_NOTE": {
    text: "Uncommitted changes that were in it are not brought back.",
  },
  "WORKTREE.MISSING_BRANCH": {
    text: "The worktree and its branch are gone",
    detail:
      "The folder was deleted outside Verdikt, and the branch no longer exists in {repo}. Verdikt can start a new worktree on {base}. The task keeps its documents and its conversation.",
  },
  "WORKTREE.MISSING_BRANCH_NOTE": {
    text: "Commits that were only on the deleted branch are not brought back.",
  },
  "WORKTREE.MISSING_STATE": { text: "Worktree missing" },
  "WORKTREE.PATH_NOT_FOUND": { text: "Not found" },
  "WORKTREE.BRANCH_KEPT": { text: "Kept, with its commits" },
  "WORKTREE.BRANCH_DELETED": { text: "Deleted" },
  "WORKTREE.RESTORE": { text: "Restore", detail: "Restore the worktree" },
  "WORKTREE.NEW_FROM_BASE": { text: "New worktree on {base}" },
} as const satisfies Record<
  ArchiveCode,
  { text: string; detail?: string; action?: string }
>;
