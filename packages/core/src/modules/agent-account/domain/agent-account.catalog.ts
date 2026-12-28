import {
  AGENT_DESCRIPTIONS,
  type AgentName,
  AGENT_BEFORE_NAMES,
} from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";

export const OWN_ACCOUNT_ID = "own";

export const PERSONAL_SPACE_ID = "personal";

export const ACCOUNT_AGENT: AgentName =
  AGENT_DESCRIPTIONS.find(({ accounts }) => accounts)?.id ?? AGENT_BEFORE_NAMES;
