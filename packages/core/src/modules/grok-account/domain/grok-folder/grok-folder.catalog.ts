import type {
  AccountFolderLayout,
  FileSources,
} from "@repo/core/modules/account-folder/domain/account-folder.types";
import {
  GROK_PROJECTS_FOLDER,
  GROK_SESSIONS_FOLDER,
} from "@repo/core/modules/grok/domain/grok-agent/grok-conversation.catalog";

const DECIDED_AT = /^decided_at\s*=\s*(?<at>\d+)\s*$/mu;
const HEADER = /^\[[^\n]*\]\s*$/u;

function linesOf(text: string | null): string[] {
  return (text ?? "").split("\n").filter((line) => line.trim() !== "");
}

function decisionsIn(text: string | null): Map<string, string> {
  const decisions = new Map<string, string>();
  let folder: string | null = null;
  for (const line of linesOf(text)) {
    if (HEADER.test(line)) {
      folder = line.trim();
      decisions.set(folder, "");
    } else if (folder !== null) {
      decisions.set(folder, `${decisions.get(folder) ?? ""}${line}\n`);
    }
  }
  return decisions;
}

function decidedAt(decision: string | undefined): number {
  return Number(DECIDED_AT.exec(decision ?? "")?.groups?.at ?? -1);
}

function trustedFolders({ own, here }: FileSources): string | null {
  const decisions = decisionsIn(here);
  const newer = [...decisionsIn(own)].filter(
    ([folder, decision]) =>
      !decisions.has(folder) ||
      decidedAt(decision) > decidedAt(decisions.get(folder)),
  );
  return newer.length === 0
    ? null
    : [...new Map([...decisions, ...newer])]
        .map(([folder, decision]) => `${folder}\n${decision}`)
        .join("\n");
}

function hookFolders({ own, here, ownFolder }: FileSources): string | null {
  const folders = [
    ...new Set([...(ownFolder === null ? [] : [ownFolder]), ...linesOf(own)]),
  ];
  return folders.length === 0 && here === null
    ? null
    : folders.map((folder) => `${folder}\n`).join("");
}

export const GROK_FOLDER_LAYOUT: AccountFolderLayout = {
  provider: "grok",
  accounts: "grok-accounts",
  conversations: "grok-conversations",
  kept: [
    { seen: GROK_PROJECTS_FOLDER, kept: GROK_PROJECTS_FOLDER },
    { seen: GROK_SESSIONS_FOLDER, kept: GROK_SESSIONS_FOLDER },
  ],
  links: [
    "pager.toml",
    "lsp.json",
    "mcp.json",
    "keybindings.toml",
    "AGENTS.md",
    "skills",
    "agents",
    "commands",
    "rules",
    "plugins",
    "installed-plugins",
    "workflows",
    "personas",
    "marketplace-cache",
    "managed-skills",
  ],
  copies: ["config.toml", "sandbox.toml", "disabled-hooks"],
  written: [
    { name: "trusted_folders.toml", ownFolder: null, textOf: trustedFolders },
    { name: "hooks-paths", ownFolder: "hooks", textOf: hookFolders },
  ],
  seed: null,
};
