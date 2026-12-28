import type { INestApplicationContext } from "@nestjs/common";
import {
  type AgentConversation,
  AgentProviderService,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import type { HookFacts } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { hookFactsOf } from "@repo/core/modules/claude-code/adapters/claude-code/hook-body.mapper";
import {
  messageSaidIn,
  transcriptMessageOf,
} from "@repo/core/modules/claude-code/adapters/claude-code/transcript-message.mapper";
import { messageUsageOf } from "@repo/core/modules/claude-code/adapters/claude-code/transcript-usage.mapper";

export const CLAUDE_CONVERSATION: AgentConversation = {
  folder: () => "/home/ada/.claude/projects",
  isNamed: (inside, conversationId) =>
    inside.length === 2 && inside[1] === `${conversationId}.jsonl`,
  turnIn: transcriptMessageOf,
  saidIn: messageSaidIn,
  usageIn: messageUsageOf,
};

export const NO_HOOK_FACTS: HookFacts = {
  ...hookFactsOf({}),
  asksUser: false,
};

export function conversationsOfAgent(
  app: INestApplicationContext,
  agent = "claude",
): AgentConversation {
  const conversation =
    app.get(AgentProviderService, { strict: false }).get(agent).sessions
      ?.conversation ?? null;
  if (conversation === null) {
    throw new TypeError(`the agent ${agent} has no conversation to read`);
  }
  return conversation;
}
