export interface ArchivedTask {
  id: string;
  title: string;
  flowName: string | null;
  repoName: string;
  sessionCount: number;
  documentCount: number | null;
  onCheckout: boolean;
  archivedAt: Date;
}

export interface ArchivedSession {
  id: string;
  title: string;
  taskId: string;
  taskTitle: string;
  repoName: string;
  archivedAt: Date;
}

export interface ArchivedFlowConversation {
  id: string;
  flowId: string;
  flowName: string;
  request: string;
  place: string;
  archivedAt: Date;
}

export interface ArchivedToolConversation {
  id: string;
  repoId: string | null;
  toolName: string;
  request: string;
  place: string;
  archivedAt: Date;
}

export interface ListArchivedResponseDto {
  tasks: ArchivedTask[];
  flowConversations: ArchivedFlowConversation[];
  toolConversations: ArchivedToolConversation[];
  sessions: ArchivedSession[];
}
