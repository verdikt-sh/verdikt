import { Command } from "@nestjs/cqrs";
import type { ReplyToCommentThreadResponseDto } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.response.dto";

export interface ReplyToCommentThreadProps {
  threadId: string;
  id: string;
  body: string;
  writtenWith: string | null;
}

export class ReplyToCommentThreadCommand extends Command<ReplyToCommentThreadResponseDto> {
  public constructor(public readonly props: ReplyToCommentThreadProps) {
    super();
  }
}
