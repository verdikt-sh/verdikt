import type {
  AgentSidePlace,
  AgentStartConversation,
} from "@repo/core/modules/agent-provider/domain/agent/agent.types";

export const GROK_PROJECTS_FOLDER = "agent-host/projects";

export const GROK_SESSIONS_FOLDER = "agent-host/sessions";

export const LOCKED_SANDBOX = "read-only";

export const NO_SANDBOX = "off";

const ABOUT_FILE = "meta.json";

const SANDBOX_FILE = "grok-sandbox-profile";

const SERVERS_FOLDER = "workspaces/verdikt";

const USAGE_FILE = "usage.json";

const SESSION_PLACE = "session";

const SESSION_FILE = "session.sqlite";

const TOOLS_FOLDER = "agent-tools";

const TOOL_OUTPUT = /agent-tools[\\/]+(?<name>[\w-]+(?:\.[\w-]+)*)/gu;

const LEFT_OUT = [".lock", "-wal", "-shm", "-journal"];

const TRANSCRIPTS_FOLDER = "agent-transcripts";

const CONVERSATION_EXTENSION = ".jsonl";

const CONVERSATION_FILE =
  /^(?<home>.*)\/agent-host\/projects\/(?<project>[^/]+)\/agent-transcripts\/(?<id>[^/]+)\/\k<id>\.jsonl$/u;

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
  const folder = [home, GROK_SESSIONS_FOLDER, conversationId].join("/");
  return {
    about: `${folder}/${ABOUT_FILE}`,
    sandbox: `${folder}/${SANDBOX_FILE}`,
  };
}

export function serversFolderIn(home: string): string {
  return `${home}/${SERVERS_FOLDER}`;
}

export function usageFileOf(home: string, conversationId: string): string {
  return [home, GROK_SESSIONS_FOLDER, conversationId, USAGE_FILE].join("/");
}

export function homeOfProjects(projectsFolder: string): string {
  return projectsFolder.slice(0, -(GROK_PROJECTS_FOLDER.length + 1));
}

export function carriedConversationTo(
  projectsFolder: string,
  file: string,
): { file: string; folders: { from: string; to: string }[] } | null {
  const { home, project, id } = CONVERSATION_FILE.exec(file)?.groups ?? {};
  if (home === undefined || project === undefined || id === undefined) {
    return null;
  }
  const sessionIn = (one: string): string =>
    [one, GROK_SESSIONS_FOLDER, id].join("/");
  return {
    file: [projectsFolder, project, ...insideProjectOf(id)].join("/"),
    folders: [
      { from: sessionIn(home), to: sessionIn(homeOfProjects(projectsFolder)) },
    ],
  };
}

export function sidePlacesOf(file: string): AgentSidePlace[] {
  const { home, project, id } = CONVERSATION_FILE.exec(file)?.groups ?? {};
  if (home === undefined || project === undefined || id === undefined) {
    return [];
  }
  return [
    {
      name: SESSION_PLACE,
      folder: [home, GROK_SESSIONS_FOLDER, id].join("/"),
      needed: [SESSION_FILE, ABOUT_FILE],
      databases: [SESSION_FILE],
      leftOut: LEFT_OUT,
      mentioned: null,
    },
    {
      name: TOOLS_FOLDER,
      folder: [home, GROK_PROJECTS_FOLDER, project, TOOLS_FOLDER].join("/"),
      needed: [],
      databases: [],
      leftOut: [],
      mentioned: {
        database: `${SESSION_PLACE}/${SESSION_FILE}`,
        as: TOOL_OUTPUT,
      },
    },
  ];
}

export function usageFileBeside(conversationFile: string): string {
  const { home, id } = CONVERSATION_FILE.exec(conversationFile)?.groups ?? {};
  return home === undefined || id === undefined
    ? conversationFile
    : usageFileOf(home, id);
}
