import type { Agent, AgentCapability } from "@repo/sdk";

import { capitalized } from "~/lib/capitalized";

export const AGENT_SEARCH_WORDS = "claude code codex grok";

export type ChoosingAgent = Pick<Agent, "id" | "ownPreferences">;

export const UNREAD_AGENT: ChoosingAgent = {
  id: "claude",
  ownPreferences: true,
};

export type AgentNameOf = (id: string) => string;

export function promptAgentOf(
  agents: readonly string[],
  byDefault: string,
): string {
  return agents.includes(byDefault) ? byDefault : (agents[0] ?? byDefault);
}

export function playedAgents(
  named: readonly (string | null)[],
  byDefault: string,
): string[] {
  return [...new Set(named.map((agent) => agent ?? byDefault))];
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
