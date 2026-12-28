import type { CommentThreadResponseDto } from "@repo/core/modules/comment/mappers/comment-thread.response.dto";

export interface ListTaskCommentThreadsResponseDto {
  threads: CommentThreadResponseDto[];
}
