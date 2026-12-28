import type { CommandsOf } from "./command-card.js";
import type { serverUpdateContract } from "./server-update.contract.js";

export const serverUpdateCommands = {
  list: {
    command: "organization updates",
    help: "Say which servers you administer have a newer version, and what it breaks",
    also: ["server version", "server behind"],
    effect: "read",
    example: "verdikt organization updates",
  },
  start: {
    command: "organization update <organization>",
    help: "Update the server of an organization to the newest stable version",
    also: ["upgrade the server"],
    effect: "ask",
    asks: "cannot-undo",
    question: "update for everybody the server of",
    done: "Started the update of the server of",
    example: "verdikt organization update northwind",
  },
  acknowledge: {
    none: "window",
    because: "it closes the notice of an update that ended in the sidebar",
  },
} as const satisfies CommandsOf<typeof serverUpdateContract>;
