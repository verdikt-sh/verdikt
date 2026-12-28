import { Command } from "@nestjs/cqrs";
import type { CreateCommentThreadResponseDto } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.response.dto";
import type { CommentAnchorProps } from "@repo/core/modules/comment/domain/comment-thread/comment-anchor.vo";

export interface CreateCommentThreadFirstComment {
  id: string;
  body: string;
}

export interface CreateCommentThreadProps {
  id: string;
  taskId: string;
  path: string;
  anchor: CommentAnchorProps;
  comment: CreateCommentThreadFirstComment;
  writtenWith: string | null;
}

export class CreateCommentThreadCommand extends Command<CreateCommentThreadResponseDto> {
  public constructor(public readonly props: CreateCommentThreadProps) {
    super();
  }
}
