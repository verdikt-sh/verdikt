import type { CommandsOf } from "./command-card.js";
import type { repoContract } from "./repo.contract.js";

export const repoCommands = {
  list: {
    command: "repo list",
    help: "List the repos Verdikt works in",
    also: ["projects", "repositories"],
    effect: "read",
    example: "verdikt repo list",
  },
  add: {
    partOf: "repo add",
    effect: "act",
    question: "add to Verdikt the repo",
  },
  addFolder: {
    command: "repo add [folder]",
    help: "Add the git repo of a folder, the current one by default",
    also: ["open a project", "connect a repository"],
    options: {
      pick: { help: "Choose the folder in the app instead" },
    },
    effect: "act",
    question: "add to Verdikt the repo",
    done: "Added",
    undo: "repo disconnect <repo>",
    example: "verdikt repo add ~/code/storefront",
  },
  disconnect: {
    command: "repo disconnect <repo>",
    help: "Take a repo out of Verdikt, its folder stays as it is",
    also: ["remove a repository"],
    effect: "act",
    question: "disconnect the repo",
    done: "Disconnected",
    undo: "repo add <folder>",
    example: "verdikt repo disconnect storefront",
  },
  branches: {
    command: "repo branches [repo]",
    help: "List the branches a task can start from",
    effect: "read",
    example: "verdikt repo branches storefront",
  },
  taskStart: {
    none: "window",
    because:
      "Says which branch the New task dialog starts from when it opens beside a task; a command names it with --branch",
  },
  startFrom: {
    command: "repo start-from <repo> <branch>",
    help: "Choose the branch the tasks of a repo start from",
    also: ["base branch"],
    effect: "act",
    question: "change the start branch of the repo",
    done: "Changed the start branch of",
    example: "verdikt repo start-from storefront origin/main",
  },
  fetchAhead: {
    none: "window",
    because:
      "Fetches the repo while the user writes in New task; a command waits for the fetch as it creates the task",
  },
} as const satisfies CommandsOf<typeof repoContract>;
