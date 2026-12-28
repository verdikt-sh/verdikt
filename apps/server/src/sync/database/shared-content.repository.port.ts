export const SHARED_CONTENT_REPOSITORY = Symbol("SHARED_CONTENT_REPOSITORY");

export interface SharedTask {
  id: string;
  title: string;
  repoName: string;
}

export interface SharedTasks {
  organizationId: string;
  ids: readonly string[];
}

export interface SharedRepoNames {
  organizationId: string;
  memberId: string | null;
}

export interface CommentFilters {
  organizationId: string;
  since: Date;
  until: Date | null;
  repoName: string | null;
  memberId: string | null;
}

interface MemberOnDocument {
  memberId: string;
  task: SharedTask;
  path: string;
  lastAt: Date;
}

export interface StartedThreads extends MemberOnDocument {
  threads: number;
  open: number;
}

export interface WrittenComments extends MemberOnDocument {
  comments: number;
}

export interface SharedContentRepositoryPort {
  tasks(shared: SharedTasks): Promise<SharedTask[]>;
  repoNames(shared: SharedRepoNames): Promise<string[]>;
  threads(filters: CommentFilters): Promise<StartedThreads[]>;
  comments(filters: CommentFilters): Promise<WrittenComments[]>;
}
