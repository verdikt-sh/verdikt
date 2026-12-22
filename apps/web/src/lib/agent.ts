import type { AgentName } from "@repo/sdk";

export type AgentLabel = "Claude" | "Codex";

const LABELS: Record<AgentName, AgentLabel> = {
  claude: "Claude",
  codex: "Codex",
};

export function agentLabel(name: AgentName): AgentLabel {
  return LABELS[name];
}
