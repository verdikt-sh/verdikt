export interface ArchivedTask {
  id: string;
  title: string;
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

export interface ListArchivedResponseDto {
  tasks: ArchivedTask[];
  sessions: ArchivedSession[];
}
