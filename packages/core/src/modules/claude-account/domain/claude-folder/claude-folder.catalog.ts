import type { AccountFolderLayout } from "@repo/core/modules/account-folder/domain/account-folder.types";

const SIGN_IN_KEYS: ReadonlySet<string> = new Set([
  "oauthAccount",
  "primaryApiKey",
  "customApiKeyResponses",
]);

function seededSettings(own: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(own);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const kept = Object.fromEntries(
    Object.entries(parsed).filter(([key]) => !SIGN_IN_KEYS.has(key)),
  );
  return `${JSON.stringify(kept, null, 2)}\n`;
}

export const CLAUDE_FOLDER_LAYOUT: AccountFolderLayout = {
  provider: "claude",
  accounts: "claude-accounts",
  conversations: "claude-conversations",
  kept: [{ seen: "projects", kept: "" }],
  links: [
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
  ],
  copies: [],
  written: [],
  seed: { name: ".claude.json", textOf: seededSettings },
};
