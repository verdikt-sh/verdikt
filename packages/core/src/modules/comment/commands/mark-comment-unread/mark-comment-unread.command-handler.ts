import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { MarkCommentUnreadCommand } from "@repo/core/modules/comment/commands/mark-comment-unread/mark-comment-unread.command";
import { CommentReadService } from "@repo/core/modules/comment/services/comment-read/comment-read.service";

@CommandHandler(MarkCommentUnreadCommand)
@Injectable()
export class MarkCommentUnreadCommandHandler implements ICommandHandler<MarkCommentUnreadCommand> {
  public constructor(private readonly reads: CommentReadService) {}

  public async execute({ props }: MarkCommentUnreadCommand): Promise<void> {
    await this.reads.markUnread(props.threadId, props.commentId);
  }
}
