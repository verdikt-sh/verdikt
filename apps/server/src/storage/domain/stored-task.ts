export interface StoredTask {
  id: string;
  repoName: string;
  archivedAt: Date | null;
}

export interface StoredTasks {
  find(ids: readonly string[]): Promise<StoredTask[]>;
}
