import { settingsOf } from "~/features/settings/lib/setting";

export const REPORT_SETTINGS = settingsOf("reports", {
  "report-writer": {
    title: "Who writes the issue",
    words: "problem report bug claude",
  },
  "report-with-gh": {
    title: "Post with the GitHub CLI",
    words: "problem report bug gh browser",
  },
  "report-actions": {
    title: "Attach your last actions",
    words: "problem report bug prompts privacy",
  },
});
