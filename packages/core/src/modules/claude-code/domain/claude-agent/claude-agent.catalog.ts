import type { AgentDescription } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { claudeModelNameOf } from "@repo/core/modules/claude-code/domain/claude-price/claude-price.catalog";

export const CLAUDE_AGENT = {
  id: "claude",
  label: "Claude Code",
  shortLabel: "Claude",
  icon: "M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M7.5 4.2l9 15.6M16.5 4.2l-9 15.6",
  command: "claude",
  installCommand: "curl -fsSL https://claude.ai/install.sh | bash",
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
  accounts: true,
  environmentPrefix: "CLAUDE",
  fastModeCost: "billed in usage credits",
  skillsFolder: ".claude/skills",
  projectSettings: [".claude/settings.json", ".claude/settings.local.json"],
  modelPrefixes: ["claude-", "fable", "haiku", "mythos", "opus", "sonnet"],
  modelNameOf: claudeModelNameOf,
  step: {
    runs: "session",
    capabilities: ["mcp", "resume", "workflow", "usage"],
    runsCommandUnder: null,
  },
} as const satisfies AgentDescription;
