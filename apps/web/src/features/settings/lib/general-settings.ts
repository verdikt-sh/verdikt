import { settingsOf } from "~/features/settings/lib/setting";
import { AGENT_SEARCH_WORDS } from "~/lib/agents";

export const GENERAL_SETTINGS = settingsOf("general", {
  updates: { title: "Updates", words: "version release notes about" },
  "command-line": {
    title: "Command line",
    words: "terminal shell cli verdikt path install",
  },
  "report-writer": {
    title: "Who writes the issue",
    words: `${AGENT_SEARCH_WORDS} problem report bug agent`,
  },
  "report-with-gh": {
    title: "Post with the GitHub CLI",
    words: "problem report bug agent gh browser",
  },
  "report-actions": {
    title: "Attach your last actions",
    words: "problem report bug agent prompts privacy",
  },
});
