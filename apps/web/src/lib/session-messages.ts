import type { ExceptionCode } from "@repo/sdk/exception-codes";

import type { Message } from "~/lib/page-messages";

type SessionExceptionCode = Extract<
  ExceptionCode,
  `SESSION.${string}` | `AGENT.${string}`
>;

export const SESSION_EXCEPTION_MESSAGES = {
  "AGENT.NOT_SET_UP": {
    text: "This version of Verdikt does not have the agent of this session.",
    detail: "Update Verdikt, or start a new session with another agent.",
  },
  "AGENT.MISSING": {
    text: "The agent of this session is not installed on this device.",
  },
  "AGENT.WITHOUT_COMMAND": {
    text: "This agent cannot write a flow or a tool: it does not run the verdikt command in a session.",
  },
  "AGENT.CANNOT_LOCK": {
    text: "This agent cannot work on a task picked up from someone else.",
    detail:
      "It would be able to write in their task folder. Start the session with another agent.",
  },
  "AGENT.CANNOT_PLAY_STEP": {
    text: "The agent of this session cannot play this step.",
    detail: "The step says why in its flow.",
  },
  "AGENT.SKILLS_UNREAD": {
    text: "The agent did not give its list of skills.",
  },
  "AGENT.WITHOUT_SESSIONS": {
    text: "This agent holds no session.",
    detail: "Start the session with another agent.",
  },
  "AGENT.MODEL_NOT_LISTED": {
    text: "The agent of this session no longer offers its model.",
    detail: "Start a new session with another model.",
  },
  "SESSION.OFF": {
    text: "This session is off. Its conversation is kept.",
  },
  "SESSION.CANNOT_RESUME": {
    text: "This agent cannot go on with a conversation it started.",
    detail: "Start a new session, or retry the step.",
  },
  "SESSION.SKILL_FILE_MISSING": {
    text: "The skill of this step has no SKILL.md to read.",
  },
  "SESSION.ALREADY_RUNNING": {
    text: "This session's agent is still running.",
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
      "“{title}” cannot resume: {agent} no longer has this conversation, and Verdikt has no copy of it to put back. The worktree, the branch and the documents of the task are untouched.",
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
