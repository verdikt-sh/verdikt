import type { CommandsOf } from "./command-card.js";
import type { openInContract } from "./open-in.contract.js";

export const openInCommands = {
  list: {
    command: "open list",
    help: "List the apps a task or a file can open in",
    also: ["editors"],
    effect: "read",
    example: "verdikt open list",
  },
  save: [
    {
      command: "open set <name> [shell-command]",
      help: "Add a command of your own to the apps a task opens in",
      options: {
        rename: { value: "name", help: "Give your own command another name" },
        hide: { help: "Hide the app of this name instead" },
        show: { help: "Show again the app of this name instead" },
        remove: { help: "Take your own command of this name out instead" },
      },
      effect: "act",
      asksWhen: ["adds-command"],
      question: "add to the apps a task opens in the command",
      done: "Saved",
      example: "verdikt open set 'Git UI' 'gitui -d {path}'",
    },
    {
      command: "open move <app>",
      help: "Move an app in the list, to the end or before another one",
      also: ["default editor", "reorder"],
      options: {
        before: { value: "app", help: "The app it goes before" },
      },
      effect: "act",
      question: "move in the list of apps the app",
      done: "Moved",
      example: "verdikt open move cursor --before 'Git UI'",
    },
  ],
  openTask: {
    command: "open task <app>",
    help: "Open the worktree of a task in another app",
    also: ["editor", "terminal", "finder"],
    takes: ["task"],
    effect: "act",
    asksWhen: ["leaves-sandbox"],
    question: "open in another app the task",
    done: "Opened",
    example: "verdikt open task cursor --task 7f3a",
  },
  openFile: {
    command: "open file <file>",
    help: "Open a file of a task in another app",
    options: {
      with: { value: "app", help: "editor, default-app or file-manager" },
    },
    takes: ["task"],
    effect: "act",
    asksWhen: ["leaves-sandbox"],
    question: "open in another app the file",
    done: "Opened",
    example: "verdikt open file src/login.ts --with editor",
  },
} as const satisfies CommandsOf<typeof openInContract>;
