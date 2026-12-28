import type { archiveContract } from "./archive.contract.js";
import type { CommandsOf } from "./command-card.js";

export const archiveCommands = {
  task: { partOf: "task show", effect: "read" },
  documents: { partOf: "document read", effect: "read" },
  readDocument: { partOf: "document read", effect: "read" },
  readDocumentBytes: { partOf: "document read", effect: "read" },
  conversation: {
    command: "session conversation <session>",
    help: "Print what was said in a session, one of an archived task too",
    also: [
      "read a conversation",
      "messages of a session",
      "transcript",
      "history of a session",
    ],
    takes: ["task"],
    effect: "read",
    example: "verdikt session conversation 7f3a --task 91ce",
  },
  conversationsHere: { partOf: "task list", effect: "read" },
  serverConversations: { partOf: "task show", effect: "read" },
  downloadConversation: {
    command: "session download <session>",
    help: "Download the conversation of an archived task from its organization",
    also: ["get a conversation back", "fetch a conversation"],
    takes: ["task"],
    effect: "act",
    question: "download the conversation of the session",
    done: "Downloaded the conversation of",
    example: "verdikt session download 7f3a --task 91ce",
  },
} as const satisfies CommandsOf<typeof archiveContract>;
