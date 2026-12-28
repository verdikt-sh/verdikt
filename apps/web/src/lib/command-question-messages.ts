import type { Message } from "~/lib/page-messages";

export type CommandQuestionCode =
  | "COMMAND_QUESTION.CANNOT_UNDO"
  | "COMMAND_QUESTION.FAILED"
  | "COMMAND_QUESTION.GONE"
  | "COMMAND_QUESTION.NOT_ANSWERED"
  | "COMMAND_QUESTION.SCRIPT_CHANGED"
  | "COMMAND_QUESTION.STEP"
  | "COMMAND_QUESTION.DETAILS"
  | "COMMAND_QUESTION.HIDDEN";

export const COMMAND_QUESTION_MESSAGES = {
  "COMMAND_QUESTION.CANNOT_UNDO": { text: "This can't be undone." },
  "COMMAND_QUESTION.FAILED": {
    text: "What you allowed could not be done",
    detail: "{cause}",
  },
  "COMMAND_QUESTION.GONE": {
    text: "This question was withdrawn. Nothing was done.",
  },
  "COMMAND_QUESTION.NOT_ANSWERED": { text: "Your answer was not sent" },
  "COMMAND_QUESTION.SCRIPT_CHANGED": {
    text: "The script changed since the question",
    detail: "Deny it: the agent can ask again with the new content.",
  },
  "COMMAND_QUESTION.STEP": {
    text: "This is what the step goes on with once approved.",
  },
  "COMMAND_QUESTION.DETAILS": { text: "Read it before you answer." },
  "COMMAND_QUESTION.HIDDEN": {
    text: "The agent never sees what you type here.",
  },
} as const satisfies Record<CommandQuestionCode, Message>;
