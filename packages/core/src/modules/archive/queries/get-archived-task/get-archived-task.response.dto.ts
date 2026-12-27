import type { AgentName } from "@repo/core/modules/session/session.service";

export type ArchivedFiles = "gone" | "here" | "checkout";

export interface ArchivedTaskSessionResponseDto {
  id: string;
  title: string;
  agent: AgentName;
  lastActiveAt: Date;
  hasConversation: boolean;
}

export interface ArchivedTaskFlowConversationResponseDto {
  sessionId: string;
  flowId: string;
  flowName: string;
  request: string;
}

export interface ArchivedTaskToolConversationResponseDto {
  sessionId: string;
  repoId: string | null;
  toolName: string;
  request: string;
}

export interface GetArchivedTaskResponseDto {
  id: string;
  title: string;
  repoName: string;
  branch: string | null;
  orgId: string | null;
  files: ArchivedFiles;
  archivedAt: Date;
  sessions: ArchivedTaskSessionResponseDto[];
  flowConversation: ArchivedTaskFlowConversationResponseDto | null;
  toolConversation: ArchivedTaskToolConversationResponseDto | null;
}
