export type TaskSaveArgs = {
  id: string;
  visibility: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  title: string;
  repoName: string;
  repoRemote: string | null;
  branch: string | null;
  position: number;
  state: string;
  pinned: boolean;
  archivedAt: string | null;
  archivedDocuments: number | null;
};

export type TaskUploadScope = {
  orgId: string;
  owner: string;
  since: Date | null;
};

export type TaskUploadPageInput = TaskUploadScope & {
  after: { updatedAt: Date; id: string } | null;
  limit: number;
};

export type TaskOutboxEntry = { args: TaskSaveArgs; revision: number };

export type TaskSent = { id: string; revision: number };
