import type { CommandsOf } from "./command-card.js";
import type { problemReportContract } from "./problem-report.contract.js";

export const problemReportCommands = {
  diagnostics: {
    command: "diagnostics",
    help: "Print what helps to understand a problem of Verdikt",
    also: ["logs", "debug"],
    takes: ["session"],
    effect: "read",
    example: "verdikt diagnostics",
  },
  draft: { partOf: "report create", effect: "read" },
  tracker: { partOf: "report create", effect: "read" },
  writer: { partOf: "report create", effect: "read" },
  watchWriting: { partOf: "report create", effect: "read" },
  create: {
    command: "report create <words>",
    help: "Report a problem of Verdikt or propose something, in public",
    also: ["bug", "issue", "feature request", "feedback"],
    options: {
      title: { value: "title", help: "The title, written for you by default" },
      feature: { help: "A proposal rather than a problem" },
      diagnostics: { help: "Attach the diagnostics" },
      "as-is": {
        help: "Publish your own words, not what an agent writes from them",
      },
      browser: { help: "Print the address of the filled form instead" },
    },
    takes: ["session"],
    effect: "ask",
    asks: "cannot-undo",
    review: "report",
    question: "publish the report",
    done: "Published",
    example: "verdikt report create 'The sidebar flickers' --diagnostics",
  },
  browserUrl: { partOf: "report create", effect: "read" },
} as const satisfies CommandsOf<typeof problemReportContract>;
