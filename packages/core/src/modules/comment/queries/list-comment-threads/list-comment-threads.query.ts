import { Query } from "@nestjs/cqrs";
import type { ListCommentThreadsResponseDto } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.response.dto";

export interface ListCommentThreadsProps {
  taskId: string;
  path: string | null;
}

export class ListCommentThreadsQuery extends Query<ListCommentThreadsResponseDto> {
  public constructor(public readonly props: ListCommentThreadsProps) {
    super();
  }
}
