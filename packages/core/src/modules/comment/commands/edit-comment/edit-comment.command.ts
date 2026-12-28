import { Command } from "@nestjs/cqrs";
import type { EditCommentResponseDto } from "@repo/core/modules/comment/commands/edit-comment/edit-comment.response.dto";

export interface EditCommentProps {
  threadId: string;
  commentId: string;
  body: string;
  writtenWith: string | null;
}

export class EditCommentCommand extends Command<EditCommentResponseDto> {
  public constructor(public readonly props: EditCommentProps) {
    super();
  }
}
