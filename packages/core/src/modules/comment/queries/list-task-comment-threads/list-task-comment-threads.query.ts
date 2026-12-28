import { Query } from "@nestjs/cqrs";
import type { ListTaskCommentThreadsResponseDto } from "@repo/core/modules/comment/queries/list-task-comment-threads/list-task-comment-threads.response.dto";

export interface ListTaskCommentThreadsProps {
  taskIds: readonly string[];
}

export class ListTaskCommentThreadsQuery extends Query<ListTaskCommentThreadsResponseDto> {
  public constructor(public readonly props: ListTaskCommentThreadsProps) {
    super();
  }
}
