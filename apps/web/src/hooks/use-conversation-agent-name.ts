import type { Task } from "@repo/sdk";

import { useAgentNames } from "~/api/agent.queries";
import { useWritingAgent } from "~/hooks/use-writing-agent";

export function useConversationAgentName(
  conversation: { task: Task; sessionId: string } | null,
): string | null {
  const nameOf = useAgentNames();
  const { agent } = useWritingAgent();
  const session = conversation?.task.sessions.find(
    ({ id }) => id === conversation.sessionId,
  );
  return session === undefined
    ? (agent?.shortLabel ?? null)
    : nameOf(session.agent);
}
