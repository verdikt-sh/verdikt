import type { CommandsOf } from "./command-card.js";
import type { systemContract } from "./system.contract.js";

export const systemCommands = {
  info: {
    command: "version",
    help: "Print the version of Verdikt, and the newer one when there is one",
    also: ["about", "which version"],
    effect: "read",
    example: "verdikt version",
  },
  watchCommandWrites: {
    none: "window",
    because: "Tells the window to read again after a command wrote",
  },
} as const satisfies CommandsOf<typeof systemContract>;
