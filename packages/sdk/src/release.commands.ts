import type { CommandsOf } from "./command-card.js";
import type { releaseContract } from "./release.contract.js";

export const releaseCommands = {
  newer: { partOf: "version", effect: "read" },
  checkNow: {
    command: "update check",
    help: "Look for a newer version of Verdikt now",
    also: ["upgrade"],
    effect: "read",
    example: "verdikt update check",
  },
} as const satisfies CommandsOf<typeof releaseContract>;
