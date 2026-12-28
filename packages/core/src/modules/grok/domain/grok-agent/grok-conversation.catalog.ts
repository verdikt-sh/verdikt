export const GROK_PROJECTS_FOLDER = "agent-host/projects";

const SESSIONS_FOLDER = "agent-host/sessions";

const USAGE_FILE = "usage.json";

const TRANSCRIPTS_FOLDER = "agent-transcripts";

const CONVERSATION_EXTENSION = ".jsonl";

const CONVERSATION_FILE =
  /^(?<home>.*)\/agent-host\/projects\/[^/]+\/agent-transcripts\/(?<id>[^/]+)\/\k<id>\.jsonl$/u;

export function insideProjectOf(conversationId: string): string[] {
  return [
    TRANSCRIPTS_FOLDER,
    conversationId,
    `${conversationId}${CONVERSATION_EXTENSION}`,
  ];
}

export function usageFileOf(home: string, conversationId: string): string {
  return [home, SESSIONS_FOLDER, conversationId, USAGE_FILE].join("/");
}

export function usageFileBeside(conversationFile: string): string {
  const { home, id } = CONVERSATION_FILE.exec(conversationFile)?.groups ?? {};
  return home === undefined || id === undefined
    ? conversationFile
    : usageFileOf(home, id);
}
