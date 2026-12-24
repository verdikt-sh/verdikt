import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ResolveCommentThreadCommand } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command";
import type { ResolveCommentThreadResponseDto } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.response.dto";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";

@CommandHandler(ResolveCommentThreadCommand)
@Injectable()
export class ResolveCommentThreadCommandHandler implements ICommandHandler<ResolveCommentThreadCommand> {
  readonly #mapper = new CommentThreadMapper();

  public constructor(
    @Inject(COMMENT_THREAD_REPOSITORY)
    private readonly threads: CommentThreadRepositoryPort,
    private readonly authors: CommentAuthorService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props,
  }: ResolveCommentThreadCommand): Promise<ResolveCommentThreadResponseDto> {
    const at = this.clock.now();
    const thread = await this.threads.getByIdOrThrow(props.threadId);
    const naming = await this.authors.namingInThread({ at, thread });
    thread.writtenIn(naming.author.orgId);
    const { author } = naming;
    thread.resolve(author.id, at);
    await this.threads.save(thread);
    return this.#mapper.toResponse(thread, naming);
  }
}
