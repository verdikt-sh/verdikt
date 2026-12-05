import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { MarkCommentThreadReadCommand } from "@repo/core/modules/comment/commands/mark-comment-thread-read/mark-comment-thread-read.command";
import { CommentReadService } from "@repo/core/modules/comment/services/comment-read/comment-read.service";

@CommandHandler(MarkCommentThreadReadCommand)
@Injectable()
export class MarkCommentThreadReadCommandHandler implements ICommandHandler<MarkCommentThreadReadCommand> {
  public constructor(private readonly reads: CommentReadService) {}

  public async execute({ props }: MarkCommentThreadReadCommand): Promise<void> {
    await this.reads.markRead(props.threadId, props.upTo);
  }
}
