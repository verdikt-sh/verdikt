import { AGENT_BEFORE_NAMES } from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";

export { AGENT_BEFORE_NAMES };

export function claudeCodeVersionOf(
  agent: string,
  agentVersion: string | null,
): string | null {
  return agent === AGENT_BEFORE_NAMES ? agentVersion : null;
}
