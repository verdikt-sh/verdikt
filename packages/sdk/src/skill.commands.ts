import { AGENT_OPTION } from "./agent-provider.commands.js";
import type { CommandsOf } from "./command-card.js";
import type { skillContract } from "./skill.contract.js";

export const skillCommands = {
  list: {
    command: "skill list",
    help: "List the skills an agent finds in a repo, yours and the project's",
    options: {
      repo: { value: "repo", help: "The repo, the one of the task by default" },
      agent: AGENT_OPTION,
    },
    takes: ["task"],
    effect: "read",
    example: "verdikt skill list --repo storefront",
  },
} as const satisfies CommandsOf<typeof skillContract>;
