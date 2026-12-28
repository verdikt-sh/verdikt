import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { ListTaskCommentThreadsQuery } from "@repo/core/modules/comment/queries/list-task-comment-threads/list-task-comment-threads.query";
import type { ListTaskCommentThreadsResponseDto } from "@repo/core/modules/comment/queries/list-task-comment-threads/list-task-comment-threads.response.dto";
import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";

@QueryHandler(ListTaskCommentThreadsQuery)
@Injectable()
export class ListTaskCommentThreadsQueryHandler implements IQueryHandler<ListTaskCommentThreadsQuery> {
  readonly #mapper = new CommentThreadMapper();

  public constructor(
    @Inject(COMMENT_THREAD_REPOSITORY)
    private readonly threads: CommentThreadRepositoryPort,
    private readonly authors: CommentAuthorService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props: { taskIds },
  }: ListTaskCommentThreadsQuery): Promise<ListTaskCommentThreadsResponseDto> {
    const [namingOf, threads] = await Promise.all([
      this.authors.namingOfTasks({ at: this.clock.now(), taskIds }),
      this.threads.findByTasks(taskIds),
    ]);
    return {
      threads: threads.map((thread) =>
        this.#mapper.toResponse(thread, namingOf(thread.taskId)),
      ),
    };
  }
}
