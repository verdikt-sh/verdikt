import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ReplyToCommentThreadCommand } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command";
import type { ReplyToCommentThreadResponseDto } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.response.dto";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import type { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";
import { CommentOwnerService } from "@repo/core/modules/comment/services/comment-owner/comment-owner.service";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";

@CommandHandler(ReplyToCommentThreadCommand)
@Injectable()
export class ReplyToCommentThreadCommandHandler implements ICommandHandler<ReplyToCommentThreadCommand> {
  readonly #mapper = new CommentThreadMapper();

  public constructor(
    @Inject(COMMENT_THREAD_REPOSITORY)
    private readonly threads: CommentThreadRepositoryPort,
    private readonly authors: CommentAuthorService,
    private readonly owners: CommentOwnerService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props,
  }: ReplyToCommentThreadCommand): Promise<ReplyToCommentThreadResponseDto> {
    const { thread, writer } = await this.owners.write(() => this.write(props));
    return this.#mapper.toResponse(thread, await this.authors.named(writer));
  }

  private async write(
    props: ReplyToCommentThreadCommand["props"],
  ): Promise<{ thread: CommentThreadAggregate; writer: WriteIdentity }> {
    const at = this.clock.now();
    const thread = await this.threads.getByIdOrThrow(props.threadId);
    const writer = await this.authors.writerInThread({ at, thread });
    thread.writtenIn(writer.orgId);
    thread.reply({
      id: props.id,
      body: props.body,
      writtenWith: props.writtenWith,
      author: writer,
      at,
    });
    await this.threads.save(thread);
    return { thread, writer };
  }
}
