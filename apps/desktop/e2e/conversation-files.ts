import { join } from "node:path";

export type ConversationFiles = {
  file: string;
  folder: string;
  toolResult: string;
  copies: string;
  manifest: string;
};

export function conversationFilesOf(place: {
  home: string;
  worktree: string;
  userData: string;
  sessionId: string;
  conversationId: string;
}): ConversationFiles {
  const project = join(
    place.home,
    ".claude",
    "projects",
    place.worktree.replaceAll(/[^a-zA-Z0-9]/gu, "-"),
  );
  const copies = join(place.userData, "conversations", place.sessionId);
  return {
    file: join(project, `${place.conversationId}.jsonl`),
    folder: join(project, place.conversationId),
    toolResult: join(project, place.conversationId, "tool-results", "fake.txt"),
    copies,
    manifest: join(copies, "manifest.json"),
  };
}

export const TOKENS_PER_USD = 250_000;

export function replyLine(id: string, inputTokens: number): string {
  return `${JSON.stringify({
    type: "assistant",
    timestamp: new Date().toISOString(),
    message: {
      id,
      model: "claude-opus-5-6",
      content: [],
      usage: {
        input_tokens: inputTokens,
        output_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
        speed: "standard",
      },
    },
  })}\n`;
}
