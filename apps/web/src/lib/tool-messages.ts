import type { ExceptionCode } from "@repo/sdk/exception-codes";

import type { Message } from "~/lib/page-messages";

export type ToolCode =
  | "TOOLS.NOT_LOADED"
  | "TOOL.NOT_FOUND"
  | "TOOL.IN_LINKED_FOLDER"
  | "TOOL.NOT_DELETED"
  | "TOOL.NAME_COPIED"
  | "TOOL.COMMAND_COPIED"
  | "TOOL.STEP_COPIED"
  | "TOOL.NOT_COPIED"
  | "TOOL.NOT_RUN"
  | "TOOL.NOT_STOPPED"
  | "TOOL.CHANGED_MEANWHILE"
  | "TOOL.RUN_NOT_READ"
  | "TOOL.FILES_NOT_READ"
  | "TOOL.DELETED"
  | "TOOL.QUESTION_CHANGED"
  | "TOOL.QUESTION_GONE"
  | "TOOL.SECRET_NOT_KEPT"
  | "TOOL.NOT_ANSWERED"
  | "TOOL.NAME_REFUSED"
  | "TOOL.NAME_TAKEN"
  | "TOOL.NOT_CREATED"
  | "TOOL.FOLDER_OUTSIDE"
  | "TOOL.FILE_NOT_OPENED"
  | "TOOL.NOT_WRITTEN_YET"
  | "TOOL.GUIDE_NOT_READ"
  | "TOOL_CONVERSATION.ARCHIVED"
  | "TOOL_CONVERSATION.NOT_ARCHIVED";

export const TOOL_EXCEPTION_MESSAGES = {
  "TOOL.NOT_FOUND": { text: "This tool does not exist" },
  "TOOL.IN_LINKED_FOLDER": {
    text: "This tool is in a linked folder",
    detail:
      "Its folder leads to another one. Delete the tool from the folder it is really in.",
  },
  "TOOL.NOT_DELETED": {
    text: "This tool could not be deleted",
    detail: "Its file is still there. Try again in a moment.",
  },
  "TOOL.NAME_REFUSED": {
    text: "A tool cannot have this name",
    detail:
      "Write a folder, a slash, then a name: small letters, digits and dashes.",
  },
  "TOOL.NAME_TAKEN": {
    text: "A tool already has this name",
    detail: "Pick another name, or edit that tool.",
  },
  "TOOL.NOT_CREATED": {
    text: "This tool could not be created",
    detail: "Its file could not be written in the tools folder.",
  },
  "TOOL.FOLDER_OUTSIDE": {
    text: "This folder is a link to another place",
    detail: "Pick another folder, or create the tool where the link leads.",
  },
  "TOOL.FILE_NOT_OPENED": {
    text: "The file is created, but {name} did not open",
    detail: "Open it from the page of the tool.",
  },
  "TOOL.CALL_NOT_FOUND": { text: "This run of the tool is no longer kept." },
  "TOOL.TRUST_NEEDS_PERSON": { text: "Only you can trust a tool." },
} as const satisfies Partial<Record<ExceptionCode, Message>>;

export const TOOL_MESSAGES = {
  ...TOOL_EXCEPTION_MESSAGES,
  "TOOLS.NOT_LOADED": { text: "Your tools could not be loaded." },
  "TOOL.NAME_COPIED": { text: "Name copied", detail: "{copied}" },
  "TOOL.COMMAND_COPIED": {
    text: "Command copied",
    detail: "Give it to an agent, or paste it in a script of a flow.",
  },
  "TOOL.STEP_COPIED": {
    text: "Step copied",
    detail: "Paste it under steps: in a flow.",
  },
  "TOOL.NOT_COPIED": { text: "Could not copy it" },
  "TOOL.NOT_RUN": { text: "The tool could not be run" },
  "TOOL.NOT_STOPPED": { text: "The tool could not be stopped" },
  "TOOL.CHANGED_MEANWHILE": {
    text: "Its file changed, so nothing ran. Read the new version, then run it.",
  },
  "TOOL.RUN_NOT_READ": { text: "This run could not be read." },
  "TOOL.FILES_NOT_READ": {
    text: "The files of the repository could not be read.",
  },
  "TOOL.DELETED": { text: "Tool deleted", detail: "{path}" },
  "TOOL.QUESTION_CHANGED": {
    text: "Its file changed, so nothing ran. This is the new version.",
  },
  "TOOL.QUESTION_GONE": {
    text: "{tool} did not run",
    detail: "It was no longer waiting for your answer.",
  },
  "TOOL.SECRET_NOT_KEPT": {
    text: "The value you typed was not kept",
    detail: "{tool} was no longer waiting for it.",
  },
  "TOOL.NOT_ANSWERED": {
    text: "Your answer was not taken",
    detail: "{tool} is still waiting for it. Try again in a moment.",
  },
  "TOOL.NOT_WRITTEN_YET": {
    text: "The tool shows here once Claude wrote it.",
  },
  "TOOL.GUIDE_NOT_READ": { text: "This text could not be read." },
  "TOOL_CONVERSATION.ARCHIVED": {
    text: "Conversation archived",
    detail: "{tool} · {request}",
    action: "Undo",
  },
  "TOOL_CONVERSATION.NOT_ARCHIVED": {
    text: "Couldn't archive the conversation",
    detail: "{tool} · try again in a moment.",
    action: "Try again",
  },
} as const satisfies Record<
  ToolCode | keyof typeof TOOL_EXCEPTION_MESSAGES,
  Message
>;
