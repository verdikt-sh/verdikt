import type { Agent, AgentInstallation } from "@repo/sdk";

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
    "command",
    "skills",
    "accounts",
    "print",
    "cost",
  ],
  permissionModes: [
    {
      mode: "own",
      label: "Default",
      description: "Your Claude Code settings",
    },
    {
      mode: "ask",
      label: "Ask",
      description: "Asks before edits and commands",
    },
    {
      mode: "accept-edits",
      label: "Accept edits",
      description: "Edits without asking, asks for commands",
    },
    {
      mode: "auto",
      label: "Auto",
      description: "Asks only for risky actions",
    },
    { mode: "full-access", label: "Full access", description: "Never asks" },
  ],
  newLineKeys: "\u001B\r",
  skillsFolder: ".claude/skills",
  skillSign: "/",
  startsByDefault: true,
};

export const CODEX: Agent = {
  id: "codex",
  label: "Codex",
  shortLabel: "Codex",
  icon: "M12 2.8l8 4.6",
  command: "codex",
  installCommand: "npm install -g @openai/codex",
  capabilities: [
    "sessions",
    "unattended",
    "models",
    "status",
    "resume",
    "skills",
    "sign-in",
  ],
  permissionModes: [
    { mode: "own", label: "Default", description: "Your Codex settings" },
    {
      mode: "ask",
      label: "Ask",
      description: "Reads freely, asks before edits",
    },
  ],
  newLineKeys: "\n",
  skillsFolder: null,
  skillSign: "$",
  startsByDefault: false,
};

export const CODEX_WITH_ACCOUNTS: Agent = {
  ...CODEX,
  capabilities: [...CODEX.capabilities, "accounts"],
};

export const AGENTS: Agent[] = [CLAUDE, CODEX];

export const INSTALLATION: AgentInstallation = {
  path: "/fake/bin/agent",
  version: "1.0.0",
};
