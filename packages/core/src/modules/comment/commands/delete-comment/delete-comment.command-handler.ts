import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DeleteCommentCommand } from "@repo/core/modules/comment/commands/delete-comment/delete-comment.command";
import type { DeleteCommentResponseDto } from "@repo/core/modules/comment/commands/delete-comment/delete-comment.response.dto";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";

@CommandHandler(DeleteCommentCommand)
@Injectable()
export class DeleteCommentCommandHandler implements ICommandHandler<DeleteCommentCommand> {
  readonly #mapper = new CommentThreadMapper();

  public constructor(
    @Inject(COMMENT_THREAD_REPOSITORY)
    private readonly threads: CommentThreadRepositoryPort,
    private readonly authors: CommentAuthorService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props,
  }: DeleteCommentCommand): Promise<DeleteCommentResponseDto> {
    const at = this.clock.now();
    const thread = await this.threads.getByIdOrThrow(props.threadId);
    const naming = await this.authors.namingInThread({ at, thread });
    thread.writtenIn(naming.author.orgId);
    const { author } = naming;
    thread.deleteComment({ commentId: props.commentId, by: author.id, at });
    await this.threads.save(thread);
    return {
      thread: thread.removed ? null : this.#mapper.toResponse(thread, naming),
    };
  }
}
