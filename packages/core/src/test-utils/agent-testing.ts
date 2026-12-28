import { basename, dirname, join } from "node:path";

import type { INestApplicationContext } from "@nestjs/common";
import {
  type AgentConversation,
  AgentProviderService,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  messageSaidIn,
  transcriptMessageOf,
} from "@repo/core/modules/claude-code/adapters/claude-code/transcript-message.mapper";
import { messageUsageOf } from "@repo/core/modules/claude-code/adapters/claude-code/transcript-usage.mapper";

export const CLAUDE_CONVERSATION: AgentConversation = {
  namedBy: "verdikt",
  folder: () => "/home/ada/.claude/projects",
  isNamed: (inside, conversationId) =>
    inside.length === 2 && inside[1] === `${conversationId}.jsonl`,
  carriedTo: (folder, file) => ({
    file: join(folder, basename(dirname(file)), basename(file)),
    folders: [],
  }),
  turnIn: transcriptMessageOf,
  saidIn: messageSaidIn,
  usageIn: messageUsageOf,
  unhookedIn: null,
};

export { NO_HOOK_FACTS } from "@repo/core/modules/agent-provider/agent-provider.service";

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
