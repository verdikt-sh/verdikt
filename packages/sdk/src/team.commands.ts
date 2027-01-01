import type { CommandsOf } from "./command-card.js";
import type { teamContract } from "./team.contract.js";

export const teamCommands = {
  board: {
    command: "task board",
    help: "List the tasks of the members of your organization",
    also: ["team", "colleagues", "what others do"],
    takes: ["watch"],
    effect: "read",
    example: "verdikt task board",
  },
  watchBoard: { partOf: "task board", effect: "read" },
  task: { partOf: "task show", effect: "read" },
  watchTask: { partOf: "task show", effect: "read" },
  warmTask: {
    none: "window",
    because: "a page asks for it before a member's task is opened",
  },
  readDocument: { partOf: "document read", effect: "read" },
  readDocumentBytes: { partOf: "document read", effect: "read" },
  documentPath: { partOf: "document read", effect: "read" },
  pickUpRepo: { partOf: "task pick-up", effect: "read" },
  pickUp: {
    command: "task pick-up <task>",
    help: "Go on with the task of a member, on this device",
    also: ["take over", "continue the work of a colleague"],
    options: {
      repo: { value: "repo", help: "Your copy of the repo it works in" },
    },
    effect: "act",
    asksWhen: ["leaves-sandbox"],
    question: "pick up the task",
    done: "Picked up",
    undo: "task put-down <task>",
    example: "verdikt task pick-up 7f3a",
  },
  putDown: {
    command: "task put-down <task>",
    help: "Give up a task you picked up, its sessions are kept",
    effect: "act",
    question: "put down the task",
    done: "Put down",
    undo: "task pick-up <task>",
    example: "verdikt task put-down 7f3a",
  },
} as const satisfies CommandsOf<typeof teamContract>;
