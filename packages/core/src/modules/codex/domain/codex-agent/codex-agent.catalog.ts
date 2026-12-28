import type { AgentDescription } from "@repo/core/modules/agent-provider/domain/agent/agent.types";

export const CODEX_AGENT = {
  id: "codex",
  label: "Codex",
  shortLabel: "Codex",
  icon: "M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4zM8.5 9.8l2.6 2.2-2.6 2.2M12.8 14.6h3",
  command: "codex",
  installCommand: "npm install -g @openai/codex",
  permissionModes: [],
  newLineKeys: null,
  accounts: false,
  environmentPrefix: "CODEX",
  skillsFolder: null,
  projectSettings: [],
  step: {
    runs: "unattended",
    capabilities: [],
    runsCommandUnder: "full-access",
  },
} as const satisfies AgentDescription;
