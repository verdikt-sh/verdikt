import type { CommandsOf } from "./command-card.js";
import type { labelContract } from "./label.contract.js";

export const labelCommands = {
  tasks: {
    command: "label show",
    help: "Show the labels of a task, and who set each",
    also: ["which client is this task for"],
    takes: ["task", "watch"],
    effect: "read",
    example: "verdikt label show --task 7f3a",
  },
  used: {
    command: "label list",
    help: "List the labels your tasks carry, and on how many tasks",
    also: ["clients", "projects", "tags"],
    takes: ["organization"],
    effect: "read",
    example: "verdikt label list",
  },
  set: [
    {
      command: "label set <label...>",
      help: "Say what a task is for, as key=value or a key, over the value it had",
      also: ["add a label", "tag a task", "note the client", "set the project"],
      takes: ["task"],
      effect: "act",
      question: "label the task",
      done: "Labelled",
      example: "verdikt label set client=acme project=site",
      examples: ["verdikt label set internal --task 7f3a"],
    },
    {
      command: "label remove <key...>",
      help: "Take labels off a task, by their keys",
      also: ["delete a label", "untag"],
      takes: ["task"],
      effect: "act",
      question: "take a label off the task",
      done: "Took the labels off",
      example: "verdikt label remove client --task 7f3a",
    },
  ],
  rename: {
    command: "label rename <label> <to>",
    help: "Rename a label or its value on every task that has it",
    also: ["merge two labels", "correct a client"],
    takes: ["organization"],
    effect: "ask",
    asks: "reaches-many-tasks",
    question: "rename on every task the label",
    done: "Renamed",
    example: "verdikt label rename client=acme 'client=Acme Corp'",
    examples: ["verdikt label rename urgent priority"],
  },
  hide: {
    command: "label hide <label>",
    help: "Remove a label from every task that has it",
    also: ["delete a label everywhere"],
    takes: ["organization"],
    effect: "ask",
    asks: "cannot-undo",
    question: "remove from every task the label",
    lasting:
      "Every task that has it loses it, for every member who sees them. You cannot undo it from the command.",
    done: "Removed from every task",
    example: "verdikt label hide client=test",
  },
  undoNames: {
    none: "window",
    because:
      "Puts back what the last rename of a window changed, with what that window kept of it",
  },
  watchChanges: { partOf: "label show", effect: "read" },
} as const satisfies CommandsOf<typeof labelContract>;
