import type { Message } from "~/lib/page-messages";

export type SessionNoteCode =
  | "SESSION.NEXT_TO_OTHERS"
  | "SESSION.OUTSIDE_FLOW"
  | "SESSION.IN_CHECKOUT"
  | "SESSION.ON_MEMBER_TASK"
  | "SESSION.REPO_NOT_HERE";

export const SESSION_NOTE_MESSAGES = {
  "SESSION.NEXT_TO_OTHERS": {
    text: "Runs in the task's worktree, next to its other sessions.",
  },
  "SESSION.OUTSIDE_FLOW": {
    text: "Runs in the worktree of the task, outside the flow.",
  },
  "SESSION.IN_CHECKOUT": {
    text: "Runs in your checkout: this task has no worktree.",
  },
  "SESSION.ON_MEMBER_TASK": {
    text: "Runs on your machine, in your own worktree. The agent can read {firstName}'s documents.",
  },
  "SESSION.REPO_NOT_HERE": {
    text: "{repoName} is not on this device. Choose the repository to run in.",
  },
} as const satisfies Record<SessionNoteCode, Message>;
