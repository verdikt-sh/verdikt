export const GROK_PROJECTS_FOLDER = "agent-host/projects";

const TRANSCRIPTS_FOLDER = "agent-transcripts";

const CONVERSATION_EXTENSION = ".jsonl";

export function insideProjectOf(conversationId: string): string[] {
  return [
    TRANSCRIPTS_FOLDER,
    conversationId,
    `${conversationId}${CONVERSATION_EXTENSION}`,
  ];
}
