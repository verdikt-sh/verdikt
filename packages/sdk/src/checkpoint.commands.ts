import type { checkpointContract } from "./checkpoint.contract.js";
import type { CommandsOf } from "./command-card.js";

const BEFORE_RESTART_OPTION = {
  "before-restart": {
    value: "number",
    help: "The run as it was before this restart, from 1",
  },
} as const;

const COMPARED_OPTIONS = {
  ...BEFORE_RESTART_OPTION,
  against: {
    value: "run",
    help: "Compare with another run, not with the start of the task",
  },
  "against-restart": {
    value: "number",
    help: "Compare with that run as it was before this restart, from 1",
  },
} as const;

export const checkpointCommands = {
  putBack: { partOf: "task show", effect: "read" },
  putBackSeen: {
    none: "window",
    because:
      "Closes the notice of the task page that says Verdikt put the files back",
  },
  runCodes: { partOf: "run code", effect: "read" },
  runCodeCounts: { partOf: "run code", effect: "read" },
  runCode: {
    command: "run code [run]",
    help: "List the files a run changed, or the code of each run of a task",
    also: ["changes of a run", "branch of a run", "compare two runs"],
    options: COMPARED_OPTIONS,
    takes: ["task"],
    effect: "read",
    example: "verdikt run code 7f3a",
  },
  runCodeFile: {
    command: "run diff <run> <file>",
    help: "Print what a run changed in a file",
    options: COMPARED_OPTIONS,
    takes: ["task"],
    effect: "read",
    example: "verdikt run diff 7f3a src/login.ts",
  },
  restartCode: { partOf: "run restart", effect: "read" },
  workFromView: { partOf: "run work-from", effect: "read" },
  workFrom: {
    command: "run work-from <run>",
    help: "Give the worktree of a task the code of one of its runs",
    also: ["go back to a run", "check out a run", "switch to a run"],
    options: BEFORE_RESTART_OPTION,
    takes: ["task", "dry-run"],
    effect: "act",
    asksWhen: ["leaves-sandbox", "person-awaited"],
    question: "give the worktree the code of the run",
    done: "Works from",
    example: "verdikt run work-from 7f3a",
  },
} as const satisfies CommandsOf<typeof checkpointContract>;
