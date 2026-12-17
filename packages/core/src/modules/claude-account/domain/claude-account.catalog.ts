export const DEFAULT_ACCOUNT_ID = "default";

export const SHARED_ITEMS = [
  "settings.json",
  "CLAUDE.md",
  "rules",
  "skills",
  "agents",
  "commands",
  "output-styles",
  "themes",
  "keybindings.json",
  "plugins",
  "projects",
  "file-history",
  "todos",
  "plans",
  "history.jsonl",
] as const;

export const ALWAYS_LINKED_ITEM = "projects";

export const ACCOUNT_LEVELS = ["session", "task", "space", "default"] as const;
