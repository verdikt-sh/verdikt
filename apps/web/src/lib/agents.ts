import type { Agent, AgentCapability, Preferences } from "@repo/sdk";

import { capitalized } from "~/lib/capitalized";

export const AGENT_SEARCH_WORDS = "claude code codex grok";

export const TASK_AGENT = "claude";

export type ChoosingAgent = Pick<Agent, "id" | "startsByDefault">;

export const UNREAD_TASK_AGENT: ChoosingAgent = {
  id: TASK_AGENT,
  startsByDefault: true,
};

export type AgentNameOf = (id: string) => string;

export function promptAgentOf(agents: readonly string[]): string {
  return agents.includes(TASK_AGENT) ? TASK_AGENT : (agents[0] ?? TASK_AGENT);
}

export function agentIn(
  agents: readonly Agent[] | undefined,
  id: string,
): Agent | null {
  return agents?.find((agent) => agent.id === id) ?? null;
}

export function agentCan(
  agent: Agent | null,
  capability: AgentCapability,
): boolean {
  return agent?.capabilities.includes(capability) === true;
}

export function agentLabelOf(
  agents: readonly Agent[] | undefined,
  id: string,
): string {
  return agentIn(agents, id)?.label ?? capitalized(id);
}

export function agentShortNameOf(
  agents: readonly Agent[] | undefined,
  id: string,
): string {
  return agentIn(agents, id)?.shortLabel ?? capitalized(id);
}

export function agentsPromptedBy(
  preferences: Pick<Preferences, "agent"> | undefined,
): string[] {
  return [...new Set([TASK_AGENT, preferences?.agent ?? TASK_AGENT])];
}
