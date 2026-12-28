import type { Agent } from "@repo/sdk";

export const CLAUDE: Agent = {
  id: "claude",
  label: "Claude Code",
  shortLabel: "Claude",
  icon: "M12 3v18",
  command: "claude",
  installCommand: "curl -fsSL https://claude.ai/install.sh | bash",
  capabilities: [
    "sessions",
    "models",
    "status",
    "resume",
    "locks-folder",
    "skills",
    "accounts",
    "print",
  ],
  permissionModes: [],
  newLineKeys: "\u001B\r",
};

export const CODEX: Agent = {
  id: "codex",
  label: "Codex",
  shortLabel: "Codex",
  icon: "M12 2.8l8 4.6",
  command: "codex",
  installCommand: "npm install -g @openai/codex",
  capabilities: ["unattended"],
  permissionModes: [],
  newLineKeys: null,
};

export const AGENTS: Agent[] = [CLAUDE, CODEX];
