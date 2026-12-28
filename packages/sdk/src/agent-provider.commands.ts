import type { agentProviderContract } from "./agent-provider.contract.js";
import type { CommandsOf } from "./command-card.js";

export const AGENT_OPTION = {
  value: "agent",
  help: "The coding agent, one of verdikt agent list, or else the one that starts by default",
} as const;

export const agentProviderCommands = {
  list: { partOf: "agent list", effect: "read" },
  find: {
    command: "agent list",
    help: "List the agents installed on this device and their version",
    also: ["claude code", "codex", "grok", "which agent"],
    effect: "read",
    example: "verdikt agent list",
  },
  signIn: {
    none: "window",
    because:
      "Fills the line of an agent in the settings, beside the command that signs it in",
  },
  models: {
    command: "agent models",
    help: "List the models a session can run on",
    options: {
      agent: AGENT_OPTION,
      fresh: { help: "Ask the agent again instead of what it last said" },
    },
    effect: "read",
    example: "verdikt agent models",
    examples: ["verdikt agent models --agent codex"],
  },
} as const satisfies CommandsOf<typeof agentProviderContract>;
