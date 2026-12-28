import type { AgentDescription } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { grokModelNameOf } from "@repo/core/modules/grok/domain/grok-price/grok-price.catalog";

export const GROK_AGENT = {
  id: "grok",
  label: "Grok",
  shortLabel: "Grok",
  icon: "M20 4L4 20M8.2 18.6a7.6 7.6 0 0 0 10.4-10.4M15.8 5.4A7.6 7.6 0 0 0 5.4 15.8",
  command: "grok",
  installCommand: "curl -fsSL https://x.ai/cli/install.sh | bash",
  permissionModes: [
    { mode: "own", label: "Default", description: "Your Grok settings" },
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
      description: "Grok reviews the requests itself",
    },
    { mode: "full-access", label: "Full access", description: "Never asks" },
  ],
  newLineKeys: "\u001B\r",
  accounts: false,
  environmentPrefix: "GROK",
  fastModeCost: null,
  skillsFolder: null,
  projectSettings: [],
  modelPrefixes: ["grok-", "composer-"],
  modelNameOf: grokModelNameOf,
  step: {
    runs: "unattended",
    capabilities: ["mcp", "resume"],
    runsCommandUnder: null,
  },
} as const satisfies AgentDescription;
