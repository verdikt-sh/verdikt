import type { SessionPermissionMode } from "@repo/core/modules/session/domain/session/session.types";

export const AGENT_NAMES = ["claude", "codex"] as const;

export type AgentName = (typeof AGENT_NAMES)[number];

export type AgentCapability = "mcp" | "resume" | "workflow" | "usage" | "hooks";

export interface AgentEntry {
  label: string;
  capabilities: readonly AgentCapability[];
  runsCommandUnder: SessionPermissionMode | null;
}

export const AGENTS: Readonly<Record<AgentName, AgentEntry>> = {
  claude: {
    label: "Claude",
    capabilities: ["mcp", "resume", "workflow", "usage", "hooks"],
    runsCommandUnder: null,
  },
  codex: {
    label: "Codex",
    capabilities: [],
    runsCommandUnder: "full-access",
  },
};

export const TASK_AGENT: AgentName = "claude";

export const AGENT_DEFAULT_MODEL = "default";

export const CODEX_SESSION_MARK = "Verdikt session: ";

export function isAgentName(value: string | null): value is AgentName {
  return AGENT_NAMES.some((name) => name === value);
}
