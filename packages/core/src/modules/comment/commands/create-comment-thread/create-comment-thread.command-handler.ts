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

@CommandHandler(CreateCommentThreadCommand)
@Injectable()
export class CreateCommentThreadCommandHandler implements ICommandHandler<CreateCommentThreadCommand> {
  readonly #mapper = new CommentThreadMapper();

  public constructor(
    @Inject(COMMENT_THREAD_REPOSITORY)
    private readonly threads: CommentThreadRepositoryPort,
    private readonly authors: CommentAuthorService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props,
  }: CreateCommentThreadCommand): Promise<CreateCommentThreadResponseDto> {
    const at = this.clock.now();
    const naming = await this.authors.namingOfTask({
      at,
      taskId: props.taskId,
    });
    const { author } = naming;
    const known = await this.threads.getById(props.id);
    if (known !== null) {
      return this.#mapper.toResponse(known, naming);
    }
    const thread = CommentThreadAggregate.open({
      ...props,
      author: { orgId: author.orgId, owner: author.id },
      at,
    });
    await this.threads.save(thread);
    return this.#mapper.toResponse(thread, naming);
  }
}
