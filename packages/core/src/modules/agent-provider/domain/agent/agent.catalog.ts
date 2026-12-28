import type { AgentDescription } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { CLAUDE_AGENT } from "@repo/core/modules/claude-code/domain/claude-agent/claude-agent.catalog";
import { CODEX_AGENT } from "@repo/core/modules/codex/domain/codex-agent/codex-agent.catalog";

const DESCRIBED = [CLAUDE_AGENT, CODEX_AGENT] as const;

export type ListedAgent = (typeof DESCRIBED)[number]["id"];

export type AgentName = string;

export const AGENT_DESCRIPTIONS: readonly AgentDescription[] = DESCRIBED;

export const AGENT_NAMES: readonly AgentName[] = DESCRIBED.map(({ id }) => id);

export const TASK_AGENT: AgentName = "claude";

export const AGENT_BEFORE_NAMES: AgentName = "claude";

const SHARED_SKILLS_FOLDER = ".agents/skills";

export const PROJECT_SKILLS_FOLDER: string =
  AGENT_DESCRIPTIONS.find(({ id }) => id === TASK_AGENT)?.skillsFolder ??
  SHARED_SKILLS_FOLDER;

export const AGENT_DEFAULT_MODEL = "default";

export function isAgentName(value: string | null): boolean {
  return AGENT_NAMES.some((name) => name === value);
}

export function agentDescriptionOf(id: string): AgentDescription | null {
  return AGENT_DESCRIPTIONS.find((agent) => agent.id === id) ?? null;
}
