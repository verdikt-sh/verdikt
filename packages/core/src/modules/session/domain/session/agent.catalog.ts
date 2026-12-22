export const AGENT_NAMES = ["claude", "codex"] as const;

export type AgentName = (typeof AGENT_NAMES)[number];

export type AgentCapability = "mcp" | "resume" | "workflow" | "usage";

export interface AgentEntry {
  label: string;
  capabilities: readonly AgentCapability[];
}

export const AGENTS: Readonly<Record<AgentName, AgentEntry>> = {
  claude: {
    label: "Claude",
    capabilities: ["mcp", "resume", "workflow", "usage"],
  },
  codex: { label: "Codex", capabilities: [] },
};

export const TASK_AGENT: AgentName = "claude";

export const AGENT_DEFAULT_MODEL = "default";

export function isAgentName(value: string | null): value is AgentName {
  return AGENT_NAMES.some((name) => name === value);
}
