import type { Agent, AgentCapability } from "@repo/sdk";

import { capitalized } from "~/lib/capitalized";

export const TASK_AGENT = "claude";

export const ACCOUNT_AGENT = "claude";

export type AgentNameOf = (id: string) => string;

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

export function agentShortNameOf(
  agents: readonly Agent[] | undefined,
  id: string,
): string {
  return agentIn(agents, id)?.shortLabel ?? capitalized(id);
}
