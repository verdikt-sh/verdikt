import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";

export interface StrayComment {
  id: string;
  orgId: string;
  owner: string;
  threadId: string;
  body: string;
  writtenWith: string | null;
  editedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface PulledCommentThreads {
  owner: string;
  threads: readonly CommentThreadAggregate[];
  strays: readonly StrayComment[];
  away: readonly string[];
  threadsOnMyTasks: ReadonlySet<string>;
}

export interface CommentWriter {
  orgId: string;
  owner: string;
}

export interface TaskWriter extends CommentWriter {
  taskId: string;
}

export interface TaskCommentsReturn {
  taskId: string;
  orgId: string;
  to: CommentWriter;
}

export interface DocumentMove {
  taskId: string;
  from: string;
  to: string;
  at: Date;
}

export const COMMENT_THREAD_REPOSITORY = Symbol("COMMENT_THREAD_REPOSITORY");

export interface CommentThreadRepositoryPort extends RepositoryPort<CommentThreadAggregate> {
  getByIdOrThrow(id: AggregateID): Promise<CommentThreadAggregate>;
  findByIds(ids: readonly AggregateID[]): Promise<CommentThreadAggregate[]>;
  findByDocument(
    taskId: string,
    path: string,
  ): Promise<CommentThreadAggregate[]>;
  findByTasks(taskIds: readonly string[]): Promise<CommentThreadAggregate[]>;
  applyRemote(pulled: PulledCommentThreads): Promise<void>;
  forgetMemberTasks(taskIds: readonly string[]): Promise<void>;
  followTasks(tasks: readonly TaskWriter[]): Promise<void>;
  returnTask(input: TaskCommentsReturn): Promise<void>;
  moveDocument(move: DocumentMove): Promise<void>;
  leaveOrganisation(orgId: string, to: CommentWriter): Promise<void>;
}
