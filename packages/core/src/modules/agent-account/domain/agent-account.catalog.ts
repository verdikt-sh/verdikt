import {
  AGENT_BEFORE_NAMES,
  AGENT_DESCRIPTIONS,
  type AgentName,
} from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";

export { AGENT_BEFORE_NAMES };
export type {
  AgentName,
  ListedAgentWithAccounts,
} from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";

const OWN_ACCOUNT_ID = "own";

export const PERSONAL_SPACE_ID = "personal";

export const ACCOUNT_AGENTS: readonly AgentName[] = AGENT_DESCRIPTIONS.filter(
  ({ accounts }) => accounts,
).map(({ id }) => id);

export function ownAccountIdOf(provider: AgentName): string {
  return provider === AGENT_BEFORE_NAMES
    ? OWN_ACCOUNT_ID
    : `${OWN_ACCOUNT_ID}-${provider}`;
}
