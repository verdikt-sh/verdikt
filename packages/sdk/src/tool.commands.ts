import type { CommandsOf } from "./command-card.js";
import type { toolContract } from "./tool.contract.js";

const TOOL_PLACE_OPTIONS = {
  repo: { value: "repo", help: "The repo the tool is of" },
  personal: { help: "Your personal tool, when a repo has one of that name" },
} as const;

export const toolCommands = {
  groups: {
    command: "tool list [folder...]",
    help: "List the tools you can run, of your projects and your own",
    also: ["scripts of a project", "show tools"],
    options: {
      repo: { value: "repo", help: "Only the tools of a repo" },
    },
    takes: ["watch"],
    effect: "read",
    example: "verdikt tool list --repo storefront",
  },
  watchCatalog: { partOf: "tool list", effect: "read" },
  get: {
    command: "tool show <tool>",
    help: "Print a tool: its inputs, its outputs, its script",
    also: ["read a tool"],
    options: TOOL_PLACE_OPTIONS,
    effect: "read",
    example: "verdikt tool show videos/resize",
  },
  uses: { partOf: "tool show", effect: "read" },
  files: {
    none: "window",
    because:
      "Fills the list a file input is picked from; a shell completes the path itself",
  },
  guide: {
    command: "tool guide",
    help: "Print how a tool is written",
    also: ["write a tool by hand"],
    effect: "read",
    example: "verdikt tool guide",
  },
  createFile: {
    command: "tool create <name>",
    help: "Create the file of a new tool and open it",
    options: {
      repo: { value: "repo", help: "The repo of a project tool" },
      personal: { help: "Create a personal tool instead of a project one" },
    },
    effect: "act",
    asksWhen: ["leaves-sandbox"],
    question: "create in your files, and open in your editor, the tool",
    done: "Created",
    undo: "tool delete <tool>",
    example: "verdikt tool create videos/resize --repo storefront",
  },
  showFile: {
    command: "tool open <tool>",
    help: "Open the script of a tool in your editor",
    options: {
      ...TOOL_PLACE_OPTIONS,
      folder: { help: "Show it in its folder instead" },
    },
    effect: "act",
    asksWhen: ["leaves-sandbox"],
    question: "open on this device the tool",
    done: "Opened",
    example: "verdikt tool open videos/resize",
  },
  remove: {
    command: "tool delete <tool>",
    help: "Delete the script of a tool",
    also: ["remove a tool"],
    options: TOOL_PLACE_OPTIONS,
    effect: "ask",
    asks: "cannot-undo",
    question: "delete the tool",
    done: "Deleted",
    example: "verdikt tool delete videos/resize",
  },
  run: {
    command: "tool run <tool> [args...]",
    passes: true,
    help: "Run a tool and print its result; its inputs follow its name",
    also: ["launch a tool", "use a tool"],
    options: {
      ...TOOL_PLACE_OPTIONS,
      trust: { help: "Trust it first: write it before the name of the tool" },
    },
    effect: "act",
    asksWhen: ["leaves-sandbox"],
    question: "run the tool",
    done: "Ran",
    example: "verdikt tool run videos/resize --width 320",
    examples: [
      "verdikt tool run videos/resize --width 320",
      "verdikt tool run --trust videos/resize --width 320",
    ],
  },
  watchCall: {
    command: "tool wait <call>",
    help: "Wait for the end of a call and print its result",
    also: ["log of a tool"],
    effect: "read",
    example: "verdikt tool wait 7f3a",
  },
  stop: {
    command: "tool stop <call>",
    help: "Stop a call that runs",
    also: ["cancel a tool"],
    effect: "act",
    question: "stop the call",
    done: "Stopped",
    example: "verdikt tool stop 7f3a",
  },
  calls: {
    command: "tool calls [tool]",
    help: "List the last calls of a tool, of a task or of every tool",
    also: ["history of a tool"],
    options: TOOL_PLACE_OPTIONS,
    takes: ["task"],
    effect: "read",
    example: "verdikt tool calls videos/resize",
  },
  lastCalls: {
    none: "window",
    because:
      "Fills the Tools page of the space shown; `tool calls` reads every space at once",
  },
  callsInEverySpace: { partOf: "tool calls", effect: "read" },
  lastCallsInEverySpace: { partOf: "tool calls", effect: "read" },
  spaceOfCall: { partOf: "tool wait", effect: "read" },
  taskCalls: { partOf: "tool calls", effect: "read" },
  watchCalls: {
    none: "plumbing",
    because:
      "Only tells the window to read its list again; `tool wait` follows a call",
  },
  watchTaskCalls: {
    none: "plumbing",
    because:
      "Only tells the window to read its list again; `tool wait` follows a call",
  },
  watchQuestions: {
    command: "tool questions",
    help: "List what the tools wait for you to answer",
    also: ["a tool waits", "allow a tool"],
    takes: ["watch"],
    effect: "read",
    example: "verdikt tool questions",
  },
  answer: {
    command: "tool answer <question> <answer>",
    help: "Answer yes or no to what a tool asks, for a person only",
    options: {
      keep: { help: "Keep trusting it while the agent of the task changes it" },
    },
    takes: ["yes"],
    effect: "ask",
    asks: "answers-for-person",
    question: "answer the question of the tool",
    done: "Answered",
    example: "verdikt tool answer 7f3a yes",
  },
} as const satisfies CommandsOf<typeof toolContract>;
