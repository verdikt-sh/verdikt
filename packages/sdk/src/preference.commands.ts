import { AGENT_OPTION } from "./agent-provider.commands.js";
import type { CommandsOf } from "./command-card.js";
import type { preferenceContract } from "./preference.contract.js";

export const preferenceCommands = {
  get: {
    command: "preference list",
    help: "List your settings and their values",
    also: ["settings", "configuration", "options"],
    effect: "read",
    example: "verdikt preference list",
  },
  set: {
    command: "preference set <name> <value>",
    help: "Change a setting",
    also: [
      "settings",
      "model",
      "default model",
      "turn off notifications",
      "turn on notifications",
      "mute notifications",
      "stop notifications",
    ],
    options: { agent: AGENT_OPTION },
    effect: "act",
    asksWhen: ["wider-rights", "new-audience"],
    question: "change the setting",
    done: "Set",
    example: "verdikt preference set effort high",
    examples: ["verdikt preference set notifyComments off"],
  },
  pickTheme: {
    command: "preference theme <theme>",
    help: "Choose the colors of the app",
    also: ["dark mode", "appearance"],
    effect: "act",
    question: "change the theme to",
    done: "Changed the theme to",
    example: "verdikt preference theme dark",
  },
} as const satisfies CommandsOf<typeof preferenceContract>;
