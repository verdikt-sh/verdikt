import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { MarkCommentsReadCommand } from "@repo/core/modules/comment/commands/mark-comments-read/mark-comments-read.command";
import { CommentReadService } from "@repo/core/modules/comment/services/comment-read/comment-read.service";

@CommandHandler(MarkCommentsReadCommand)
@Injectable()
export class MarkCommentsReadCommandHandler implements ICommandHandler<MarkCommentsReadCommand> {
  public constructor(private readonly reads: CommentReadService) {}

  public async execute({ props }: MarkCommentsReadCommand): Promise<void> {
    await this.reads.markAllRead(props);
  }
}
