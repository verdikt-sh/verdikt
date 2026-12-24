import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ReopenCommentThreadCommand } from "@repo/core/modules/comment/commands/reopen-comment-thread/reopen-comment-thread.command";
import type { ReopenCommentThreadResponseDto } from "@repo/core/modules/comment/commands/reopen-comment-thread/reopen-comment-thread.response.dto";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";

@CommandHandler(ReopenCommentThreadCommand)
@Injectable()
export class ReopenCommentThreadCommandHandler implements ICommandHandler<ReopenCommentThreadCommand> {
  readonly #mapper = new CommentThreadMapper();

  public constructor(
    @Inject(COMMENT_THREAD_REPOSITORY)
    private readonly threads: CommentThreadRepositoryPort,
    private readonly authors: CommentAuthorService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props,
  }: ReopenCommentThreadCommand): Promise<ReopenCommentThreadResponseDto> {
    const at = this.clock.now();
    const thread = await this.threads.getByIdOrThrow(props.threadId);
    const naming = await this.authors.namingInThread({ at, thread });
    thread.writtenIn(naming.author.orgId);
    thread.reopen(at);
    await this.threads.save(thread);
    return this.#mapper.toResponse(thread, naming);
  }
}
