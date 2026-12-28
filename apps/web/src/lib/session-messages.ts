import type { ExceptionCode } from "@repo/sdk/exception-codes";

import type { Message } from "~/lib/page-messages";

type SessionExceptionCode = Extract<
  ExceptionCode,
  `SESSION.${string}` | `CLAUDE_CODE.${string}` | `CODEX.${string}`
>;

export const SESSION_EXCEPTION_MESSAGES = {
  "CLAUDE_CODE.MISSING": {
    text: "Needs Claude Code, which is not installed on this device.",
  },
  "CLAUDE_CODE.MODEL_NOT_LISTED": {
    text: "Claude Code no longer offers this session's model.",
    detail: "Start a new session with another model.",
  },
  "CODEX.MISSING": {
    text: "Needs Codex, which is not installed on this device.",
  },
  "SESSION.OFF": {
    text: "This session is off. Its conversation is kept.",
  },
  "SESSION.RUNS_ONCE": {
    text: "A Codex step runs once.",
    detail: "Retry the step to run it again.",
  },
  "SESSION.SKILL_FILE_MISSING": {
    text: "The skill of this step has no SKILL.md to read.",
  },
  "SESSION.ALREADY_RUNNING": {
    text: "This session's Claude Code is still running.",
  },
  "SESSION.WAITING_FOR_INPUT": {
    text: "This session waits for an answer to what its screen asks.",
    detail: "Answer it first, then send the message.",
  },
  "SESSION.NOT_READY": {
    text: "This session is not ready to be typed in yet.",
    detail: "Its agent is still starting. Try again in a moment.",
  },
  "SESSION.CONVERSATION_NOT_FOUND": {
    text: "Conversation not found",
    detail:
      "“{title}” cannot resume: Claude Code no longer has this conversation, and Verdikt has no copy of it to put back. The worktree, the branch and the documents of the task are untouched.",
  },
  "SESSION.CONVERSATION_OUTDATED": {
    text: "Only your organisation's server can still have this conversation. Update Verdikt and that server to continue it.",
  },
  "SESSION.CONVERSATION_UNREACHABLE": {
    text: "Connect to your organisation to continue this conversation: only its server has it.",
  },
  "SESSION.TASK_ARCHIVED": {
    text: "This session's task is archived. Restore the task first.",
  },
  "SESSION.LOCK_NOT_READY": {
    text: "The worktree of this task is not ready yet.",
  },
  "SESSION.TASK_PUT_DOWN": {
    text: "This task is no longer in your sidebar. Start a new session on it from the Board.",
  },
  "SESSION.MEMBER_TASK_GONE": {
    text: "Its member archived or removed this task, so no session of it can start.",
    detail: "Its sessions stay readable here.",
  },
} as const satisfies Record<SessionExceptionCode, Message>;
