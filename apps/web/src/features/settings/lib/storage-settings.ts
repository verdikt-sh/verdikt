import { settingsOf } from "~/features/settings/lib/setting";
import { AGENT_SEARCH_WORDS } from "~/lib/agents";

export const STORAGE_SETTINGS = settingsOf("storage", {
  "storage-limit": {
    title: "Limit",
    words: "most verdikt may use maximum disk space size gb",
  },
  "storage-tasks": {
    title: "Your tasks",
    words:
      "worktrees node_modules dependencies conversations documents archive move server delete keep",
  },
  "storage-custom-rules": {
    title: "Your own rules",
    words: "custom rule pattern node_modules remove never send files folders",
  },
  "storage-history": {
    title: "History",
    words: "session events scripts costs load skill uses frictions",
  },
  "storage-app": {
    title: "The app",
    words: "caches clear database backups logs accounts",
  },
  "storage-agents": {
    title: "Kept by your agents",
    words: `${AGENT_SEARCH_WORDS} size disk`,
  },
});

export const SHARED_STORAGE_SETTINGS = settingsOf("storage", {
  "storage-sent": {
    title: "Sent to your organizations",
    words:
      "share send documents costs conversations subagents skills frictions load privacy",
  },
  "storage-teammates": {
    title: "From teammates",
    words: "download ahead documents exceptions repository member keep",
  },
});
