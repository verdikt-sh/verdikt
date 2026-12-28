import type { AgentStartConversation } from "@repo/core/modules/agent-provider/domain/agent/agent.types";

export const GROK_PROJECTS_FOLDER = "agent-host/projects";

const SESSIONS_FOLDER = "agent-host/sessions";

const ABOUT_FILE = "meta.json";

const SANDBOX_FILE = "grok-sandbox-profile";

const SERVERS_FOLDER = "workspaces/verdikt";

const USAGE_FILE = "usage.json";

const TRANSCRIPTS_FOLDER = "agent-transcripts";

const CONVERSATION_EXTENSION = ".jsonl";

const CONVERSATION_FILE =
  /^(?<home>.*)\/agent-host\/projects\/[^/]+\/agent-transcripts\/(?<id>[^/]+)\/\k<id>\.jsonl$/u;

export function conversationArgumentsOf(
  conversation: AgentStartConversation,
): string[] {
  if (conversation.kind === "new") {
    return ["--session-id", conversation.id];
  }
  if (conversation.kind === "fork") {
    return ["--resume", conversation.from, "--fork-session"];
  }
  return conversation.id === null ? [] : ["--resume", conversation.id];
}

export function pluginArgumentsOf(
  conversation: AgentStartConversation,
  folder: string | null,
): string[] {
  const keepsItsOwn =
    conversation.kind === "resume" && conversation.id !== null;
  return folder === null || keepsItsOwn ? [] : ["--plugin-dir", folder];
}

export function insideProjectOf(conversationId: string): string[] {
  return [
    TRANSCRIPTS_FOLDER,
    conversationId,
    `${conversationId}${CONVERSATION_EXTENSION}`,
  ];
}

export function aboutFilesOf(
  home: string,
  conversationId: string,
): { about: string; sandbox: string } {
  const folder = [home, SESSIONS_FOLDER, conversationId].join("/");
  return {
    about: `${folder}/${ABOUT_FILE}`,
    sandbox: `${folder}/${SANDBOX_FILE}`,
  };
}

export function serversFolderIn(home: string): string {
  return `${home}/${SERVERS_FOLDER}`;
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
