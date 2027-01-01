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
import type { LocatedConversation } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";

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
  continuesFromServer: true,
  sidePlaces: (file) =>
    ["tool-results", "subagents"].map((name) => ({
      name,
      folder: join(dirname(file), basename(file, ".jsonl"), name),
      needed: [],
      databases: [],
      leftOut: [],
      mentioned: null,
    })),
};

export function besideClaude(place: {
  conversationId: string;
  file: string;
}): LocatedConversation {
  return {
    ...place,
    beside: CLAUDE_CONVERSATION.sidePlaces?.(place.file) ?? [],
  };
}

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
