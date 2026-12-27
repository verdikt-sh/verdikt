import type { CommandsOf } from "./command-card.js";
import type { exportContract } from "./export.contract.js";

export const exportCommands = {
  run: {
    command: "export create",
    help: "Export your tasks, documents and comments in one archive",
    also: ["backup", "save everything"],
    effect: "act",
    question: "export your tasks, documents and comments",
    done: "Exported",
    example: "verdikt export create",
  },
  reveal: {
    command: "export reveal <export>",
    help: "Show an export in the file manager",
    effect: "act",
    question: "show in the file manager the export",
    done: "Showed",
    example: "verdikt export reveal verdikt-export-2026-12-26.zip",
  },
} as const satisfies CommandsOf<typeof exportContract>;
