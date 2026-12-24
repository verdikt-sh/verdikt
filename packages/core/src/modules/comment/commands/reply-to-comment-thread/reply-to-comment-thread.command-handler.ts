import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ReplyToCommentThreadCommand } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command";
import type { ReplyToCommentThreadResponseDto } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.response.dto";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";

@CommandHandler(ReplyToCommentThreadCommand)
@Injectable()
export class ReplyToCommentThreadCommandHandler implements ICommandHandler<ReplyToCommentThreadCommand> {
  readonly #mapper = new CommentThreadMapper();

  public constructor(
    @Inject(COMMENT_THREAD_REPOSITORY)
    private readonly threads: CommentThreadRepositoryPort,
    private readonly authors: CommentAuthorService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props,
  }: ReplyToCommentThreadCommand): Promise<ReplyToCommentThreadResponseDto> {
    const at = this.clock.now();
    const thread = await this.threads.getByIdOrThrow(props.threadId);
    const naming = await this.authors.namingInThread({ at, thread });
    thread.writtenIn(naming.author.orgId);
    const { author } = naming;
    thread.reply({
      id: props.id,
      body: props.body,
      author: { orgId: author.orgId, owner: author.id },
      at,
    });
    await this.threads.save(thread);
    return this.#mapper.toResponse(thread, naming);
  }
}
