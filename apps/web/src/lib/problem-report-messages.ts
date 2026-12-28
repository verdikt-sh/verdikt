export type ProblemReportCode =
  | "REPORT.NOT_DRAFTED"
  | "REPORT.EDITS_KEPT"
  | "REPORT.DIAGNOSTICS_NOT_GATHERED"
  | "REPORT.NOT_WRITTEN"
  | "REPORT.NOT_SEARCHED"
  | "REPORT.NOT_OPENED"
  | "REPORT.NOT_COPIED"
  | "REPORT.CREATED"
  | "REPORT.IN_BROWSER"
  | "REPORT.IN_BROWSER_PASTE";

export const PROBLEM_REPORT_MESSAGES = {
  "REPORT.NOT_DRAFTED": {
    text: "Couldn't prepare the issue",
    detail: "Go back and try again. Your words are still there.",
  },
  "REPORT.EDITS_KEPT": {
    text: "Your edits to the issue are kept, except where its text changes.",
    action: "Discard them",
  },
  "REPORT.DIAGNOSTICS_NOT_GATHERED": {
    text: "The diagnostics could not be gathered, so the issue goes without them.",
  },
  "REPORT.NOT_WRITTEN": {
    text: "The agent couldn't write it, so your words go as they are.",
  },
  "REPORT.NOT_SEARCHED": {
    text: "Possible duplicates were not searched: the GitHub CLI is not signed in or did not answer.",
  },
  "REPORT.NOT_OPENED": { text: "Couldn't prepare the form for your browser." },
  "REPORT.NOT_COPIED": {
    text: "Couldn't copy what is too long for the form, so the browser was not opened.",
  },
  "REPORT.CREATED": {
    text: "Issue #{number} created",
    detail: "The maintainers' bots take it from here.",
    action: "Open on GitHub",
  },
  "REPORT.IN_BROWSER": {
    text: "Finish in the browser",
    detail: "Fill in what the form still asks for, then submit it.",
  },
  "REPORT.IN_BROWSER_PASTE": {
    text: "Finish in the browser",
    detail:
      "Paste from your clipboard into “{field}”: it was too long to fill in.",
  },
} as const satisfies Record<
  ProblemReportCode,
  { text: string; detail?: string; action?: string }
>;
