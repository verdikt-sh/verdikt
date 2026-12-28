import type { AgentDescription } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { codexModelNameOf } from "@repo/core/modules/codex/domain/codex-price/codex-price.catalog";

export const CODEX_SESSION_MARK = "Verdikt session: ";

export const CODEX_AGENT = {
  id: "codex",
  label: "Codex",
  shortLabel: "Codex",
  icon: "M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4zM8.5 9.8l2.6 2.2-2.6 2.2M12.8 14.6h3",
  command: "codex",
  installCommand: "npm install -g @openai/codex",
  permissionModes: [
    { mode: "own", label: "Default", description: "Your Codex settings" },
    {
      mode: "ask",
      label: "Ask",
      description: "Reads freely, asks before edits",
    },
    {
      mode: "accept-edits",
      label: "Accept edits",
      description: "Edits the worktree, asks to go beyond",
    },
    {
      mode: "auto",
      label: "Auto",
      description: "Codex reviews the requests itself",
    },
    { mode: "full-access", label: "Full access", description: "Never asks" },
  ],
  newLineKeys: "\n",
  accounts: false,
  environmentPrefix: "CODEX",
  fastModeCost: "uses more of your allowance",
  skillsFolder: null,
  projectSettings: [],
  modelPrefixes: ["gpt-", "codex-"],
  modelNameOf: codexModelNameOf,
  step: {
    runs: "unattended",
    capabilities: ["mcp", "resume", "usage"],
    runsCommandUnder: "full-access",
  },
} as const satisfies AgentDescription;
