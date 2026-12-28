import type { AccountFolderLayout } from "@repo/core/modules/account-folder/domain/account-folder.types";

export const CODEX_FOLDER_LAYOUT: AccountFolderLayout = {
  provider: "codex",
  accounts: "codex-accounts",
  conversations: "codex-conversations",
  kept: [{ seen: "sessions", kept: "" }],
  links: [
    "config.toml",
    "AGENTS.md",
    "AGENTS.override.md",
    "skills",
    "prompts",
    "rules",
    "hooks.json",
    "hooks",
    "agents",
    "plugins",
    "keybindings.json",
    "version.json",
  ],
  copies: [],
  written: [],
  seed: null,
};
