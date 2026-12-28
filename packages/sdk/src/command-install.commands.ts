import type { CommandsOf } from "./command-card.js";
import type { commandInstallContract } from "./command-install.contract.js";

export const commandInstallCommands = {
  get: {
    command: "command-line status",
    help: "Say whether this command is installed for your terminal, and where",
    effect: "read",
    example: "verdikt command-line status",
  },
  install: {
    command: "command-line install",
    help: "Install this command for your terminal",
    also: ["path"],
    effect: "ask",
    asks: "widens-rights",
    question: "install the verdikt command for your terminal",
    done: "Installed",
    undo: "command-line remove",
    example: "verdikt command-line install",
  },
  remove: {
    command: "command-line remove",
    help: "Remove this command from your terminal",
    also: ["uninstall"],
    effect: "ask",
    asks: "widens-rights",
    question: "remove the verdikt command from your terminal",
    done: "Removed",
    undo: "command-line install",
    example: "verdikt command-line remove",
  },
} as const satisfies CommandsOf<typeof commandInstallContract>;
