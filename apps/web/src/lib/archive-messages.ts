export type ArchiveCode =
  | "ARCHIVED.NOT_LOADED"
  | "ARCHIVED.TASK_NOT_LOADED"
  | "ARCHIVED.FILES_GONE"
  | "ARCHIVED.FILES_HERE"
  | "ARCHIVED.FILES_IN_CHECKOUT"
  | "ARCHIVED.RUN_PARTLY_HERE"
  | "ARCHIVED.RUN_NOT_LOADED"
  | "ARCHIVED.RUNS_NOT_LOADED"
  | "ARCHIVED.DOCUMENTS_NOT_LOADED"
  | "ARCHIVED.DOCUMENTS_UNREACHABLE"
  | "ARCHIVED.UNREACHABLE"
  | "ARCHIVED.DOWNLOADING"
  | "ARCHIVED.CONVERSATION_NOT_LOADED"
  | "ARCHIVED.CONVERSATION_KEPT"
  | "ARCHIVED.CONVERSATION_ELSEWHERE"
  | "ARCHIVED.CONVERSATION_NOT_HERE"
  | "ARCHIVED.CONVERSATION_EMPTY"
  | "ARCHIVED.CONVERSATION_CUT"
  | "ARCHIVED.CONVERSATION_READ_ONLY"
  | "ARCHIVED.CONVERSATION_SIGNED_OUT"
  | "ARCHIVED.CONVERSATION_APP_OUTDATED"
  | "ARCHIVED.CONVERSATION_SERVER_OUTDATED"
  | "ARCHIVED.CONVERSATION_PRUNED"
  | "ARCHIVED.CONVERSATION_NOT_KEPT"
  | "ARCHIVED.CONVERSATION_TOO_LARGE"
  | "ARCHIVED.CONVERSATION_CORRUPTED"
  | "ARCHIVED.CONVERSATION_NOT_DOWNLOADED"
  | "ARCHIVED.CONVERSATION_UNCHECKED"
  | "ARCHIVED.SESSIONS_PARTLY_HERE"
  | "ARCHIVED.CONVERSATIONS_UNCHECKED"
  | "ARCHIVED.ALL_OF_RUN"
  | "ARCHIVED.SOME_OF_RUN"
  | "ARCHIVED.ALL_OF_TASK"
  | "ARCHIVED.SOME_OF_TASK"
  | "ARCHIVED.CONVERSATIONS_UNREACHABLE"
  | "ARCHIVED.CONVERSATIONS_SIGNED_OUT"
  | "ARCHIVED.CONVERSATIONS_APP_OUTDATED"
  | "ARCHIVED.CONVERSATIONS_SERVER_OUTDATED"
  | "ARCHIVED.CONVERSATIONS_PRUNED"
  | "ARCHIVED.CONVERSATIONS_NOT_KEPT"
  | "ARCHIVED.CONVERSATIONS_TOO_LARGE"
  | "ARCHIVED.STEP_NOT_HERE"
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
  | "TASK.DOCUMENTS_LOST"
  | "TASK.RESTORE_INCOMPLETE"
  | "RESTORE.BRANCH_ELSEWHERE"
  | "RESTORE.BRANCH_MISSING"
  | "RESTORE.BRANCH_MISSING_KEPT"
  | "RESTORE.LOCKED_BY_OTHER"
  | "RESTORE.UNCOMMITTED_NOT_PUT_BACK"
  | "RESTORE.DOCUMENTS_ON_SERVER"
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
  "ARCHIVED.TASK_NOT_LOADED": {
    text: "This archived task could not be loaded.",
  },
  "ARCHIVED.FILES_GONE": { text: "Archived, its files are off {device}" },
  "ARCHIVED.FILES_HERE": { text: "Archived, its files are still on {device}" },
  "ARCHIVED.FILES_IN_CHECKOUT": {
    text: "Archived, it worked in your checkout",
  },
  "ARCHIVED.RUN_PARTLY_HERE": {
    text: "Some steps of this run can't be opened on {device}.",
  },
  "ARCHIVED.RUN_NOT_LOADED": { text: "This run could not be loaded." },
  "ARCHIVED.RUNS_NOT_LOADED": {
    text: "The runs of this task could not be loaded.",
  },
  "ARCHIVED.DOCUMENTS_NOT_LOADED": {
    text: "The documents of this task could not be loaded.",
  },
  "ARCHIVED.DOCUMENTS_UNREACHABLE": {
    text: "Connect to {organisation} to open its documents.",
  },
  "ARCHIVED.UNREACHABLE": { text: "Connect to {organisation} to open it" },
  "ARCHIVED.DOWNLOADING": { text: "Downloading from {organisation}" },
  "ARCHIVED.CONVERSATION_NOT_LOADED": {
    text: "This conversation could not be loaded.",
  },
  "ARCHIVED.CONVERSATION_KEPT": { text: "Conversation kept" },
  "ARCHIVED.CONVERSATION_ELSEWHERE": { text: "Not on {device}" },
  "ARCHIVED.CONVERSATION_NOT_HERE": {
    text: "Verdikt has no copy of this conversation on {device}.",
  },
  "ARCHIVED.CONVERSATION_EMPTY": {
    text: "Nothing was said in this conversation.",
  },
  "ARCHIVED.CONVERSATION_CUT": {
    text: "Only the end of this conversation is shown.",
  },
  "ARCHIVED.CONVERSATION_READ_ONLY": {
    text: "Read-only. Restore it to continue the conversation.",
  },
  "ARCHIVED.CONVERSATION_SIGNED_OUT": {
    text: "Sign in to {organisation} again to open it",
  },
  "ARCHIVED.CONVERSATION_APP_OUTDATED": { text: "Update Verdikt to open it" },
  "ARCHIVED.CONVERSATION_SERVER_OUTDATED": {
    text: "The server of {organisation} must be updated before you can open it",
  },
  "ARCHIVED.CONVERSATION_PRUNED": {
    text: "{organisation} no longer has this conversation.",
  },
  "ARCHIVED.CONVERSATION_NOT_KEPT": {
    text: "Neither {device} nor {organisation} has a copy of this conversation.",
  },
  "ARCHIVED.CONVERSATION_TOO_LARGE": {
    text: "This conversation is too large to download.",
  },
  "ARCHIVED.CONVERSATION_CORRUPTED": {
    text: "This conversation did not arrive whole from {organisation}.",
  },
  "ARCHIVED.CONVERSATION_NOT_DOWNLOADED": {
    text: "This conversation could not be downloaded.",
  },
  "ARCHIVED.CONVERSATION_UNCHECKED": {
    text: "Could not check whether {organisation} has this conversation.",
  },
  "ARCHIVED.CONVERSATIONS_UNCHECKED": {
    text: "Could not check whether {organisation} has {conversations}.",
  },
  "ARCHIVED.ALL_OF_RUN": { text: "the conversations of this run" },
  "ARCHIVED.SOME_OF_RUN": { text: "some conversations of this run" },
  "ARCHIVED.ALL_OF_TASK": { text: "the conversations of this task" },
  "ARCHIVED.SOME_OF_TASK": { text: "some conversations of this task" },
  "ARCHIVED.SESSIONS_PARTLY_HERE": {
    text: "Some sessions of this task can't be opened on {device}.",
  },
  "ARCHIVED.CONVERSATIONS_UNREACHABLE": {
    text: "Connect to {organisation} to open {conversations}.",
  },
  "ARCHIVED.CONVERSATIONS_SIGNED_OUT": {
    text: "Sign in to {organisation} again to open {conversations}.",
  },
  "ARCHIVED.CONVERSATIONS_APP_OUTDATED": {
    text: "Update Verdikt to open {conversations}.",
  },
  "ARCHIVED.CONVERSATIONS_SERVER_OUTDATED": {
    text: "The server of {organisation} must be updated before you can open {conversations}.",
  },
  "ARCHIVED.CONVERSATIONS_PRUNED": {
    text: "{organisation} no longer has {conversations}.",
  },
  "ARCHIVED.CONVERSATIONS_NOT_KEPT": {
    text: "{organisation} has no copy of {conversations}.",
  },
  "ARCHIVED.CONVERSATIONS_TOO_LARGE": {
    text: "{organisation} has {conversations}, too large to download.",
  },
  "ARCHIVED.STEP_NOT_HERE": {
    text: "Verdikt kept nothing of this step on {device}.",
  },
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
  "TASK.DOCUMENTS_LOST": {
    text: "Some documents did not come back",
    detail: "{title} · its server no longer has {files}.",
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
  "RESTORE.DOCUMENTS_ON_SERVER": {
    text: "The documents of this task are only on its organization's server, which did not give them back. Connect to it, then try again.",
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
