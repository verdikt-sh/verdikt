import type { CommandsOf } from "./command-card.js";
import type { documentContract } from "./document.contract.js";

export const documentCommands = {
  list: {
    command: "document list",
    help: "List the documents of a task, and those its variants wrote",
    also: ["plans", "research", "reports"],
    takes: ["task", "watch"],
    effect: "read",
    example: "verdikt document list --task 7f3a",
  },
  watchList: { partOf: "document list", effect: "read" },
  read: {
    command: "document read <document>",
    help: "Print a document of a task, yours or a member's",
    also: ["open a document", "download a document"],
    options: {
      path: { help: "Print where the document is instead" },
    },
    takes: ["task"],
    effect: "read",
    example: "verdikt document read plan.md --task 7f3a",
  },
  readFile: {
    command: "file read <file>",
    help: "Print a file of the worktree of a task",
    also: ["source code"],
    takes: ["task"],
    effect: "read",
    example: "verdikt file read src/login.ts --task 7f3a",
  },
  checkPaths: { partOf: "file read", effect: "read" },
  listFiles: {
    command: "file list",
    help: "List the files of the worktree of a task",
    takes: ["task", "watch"],
    effect: "read",
    example: "verdikt file list --task 7f3a",
  },
  watchFiles: { partOf: "file list", effect: "read" },
  delete: {
    command: "document delete <document...>",
    help: "Delete documents from the folder of a task",
    also: ["remove a document"],
    takes: ["task"],
    effect: "ask",
    asks: "cannot-undo",
    question: "delete the document",
    done: "Deleted",
    example: "verdikt document delete notes.md --task 7f3a",
  },
  readBytes: { partOf: "document read", effect: "read" },
  sharing: {
    command: "document sharing",
    help: "List the documents of a task its organization does not get",
    takes: ["task"],
    effect: "read",
    example: "verdikt document sharing --task 7f3a",
  },
} as const satisfies CommandsOf<typeof documentContract>;
