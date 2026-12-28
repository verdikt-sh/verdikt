import type { claudeCodeContract } from "./claude-code.contract.js";
import type { CommandsOf } from "./command-card.js";

export const claudeCodeCommands = {
  find: {
    command: "agent list",
    help: "List the agents installed on this device and their version",
    also: ["claude code", "codex", "which agent"],
    effect: "read",
    example: "verdikt agent list",
  },
  models: {
    command: "agent models",
    help: "List the models a session can run on",
    options: {
      fresh: { help: "Ask the agent again instead of what it last said" },
    },
    effect: "read",
    example: "verdikt agent models",
  },
} as const satisfies CommandsOf<typeof claudeCodeContract>;
