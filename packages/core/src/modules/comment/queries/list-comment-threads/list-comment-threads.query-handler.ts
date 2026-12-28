import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { ListCommentThreadsQuery } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.query";
import type { ListCommentThreadsResponseDto } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.response.dto";
import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";

@QueryHandler(ListCommentThreadsQuery)
@Injectable()
export class ListCommentThreadsQueryHandler implements IQueryHandler<ListCommentThreadsQuery> {
  readonly #mapper = new CommentThreadMapper();

  public constructor(
    @Inject(COMMENT_THREAD_REPOSITORY)
    private readonly threads: CommentThreadRepositoryPort,
    private readonly authors: CommentAuthorService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props,
  }: ListCommentThreadsQuery): Promise<ListCommentThreadsResponseDto> {
    const [naming, threads] = await Promise.all([
      this.authors.namingOfTask({
        at: this.clock.now(),
        taskId: props.taskId,
      }),
      props.path === null
        ? this.threads.findByTasks([props.taskId])
        : this.threads.findByDocument(props.taskId, props.path),
    ]);
    return {
      threads: threads.map((thread) => this.#mapper.toResponse(thread, naming)),
    };
  }
}
