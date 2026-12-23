import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import type { CreateCommentThreadResponseDto } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.response.dto";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";
import { CommentOwnerService } from "@repo/core/modules/comment/services/comment-owner/comment-owner.service";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";

@CommandHandler(CreateCommentThreadCommand)
@Injectable()
export class CreateCommentThreadCommandHandler implements ICommandHandler<CreateCommentThreadCommand> {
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
  }: CreateCommentThreadCommand): Promise<CreateCommentThreadResponseDto> {
    const { thread, writer } = await this.owners.write(() => this.write(props));
    return this.#mapper.toResponse(thread, await this.authors.named(writer));
  }

  private async write(
    props: CreateCommentThreadCommand["props"],
  ): Promise<{ thread: CommentThreadAggregate; writer: WriteIdentity }> {
    const at = this.clock.now();
    const writer = await this.authors.writerOfTask({
      at,
      taskId: props.taskId,
    });
    const known = await this.threads.getById(props.id);
    if (known !== null) {
      return { thread: known, writer };
    }
    const thread = CommentThreadAggregate.open({
      ...props,
      author: writer,
      at,
    });
    await this.threads.save(thread);
    return { thread, writer };
  }
}
