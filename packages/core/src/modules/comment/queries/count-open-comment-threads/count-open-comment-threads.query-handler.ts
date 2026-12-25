import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { CountOpenCommentThreadsQuery } from "@repo/core/modules/comment/queries/count-open-comment-threads/count-open-comment-threads.query";
import type { CountOpenCommentThreadsResponseDto } from "@repo/core/modules/comment/queries/count-open-comment-threads/count-open-comment-threads.response.dto";
import { CommentCountService } from "@repo/core/modules/comment/services/comment-count/comment-count.service";

@QueryHandler(CountOpenCommentThreadsQuery)
@Injectable()
export class CountOpenCommentThreadsQueryHandler implements IQueryHandler<CountOpenCommentThreadsQuery> {
  public constructor(private readonly counts: CommentCountService) {}

  public async execute({
    props,
  }: CountOpenCommentThreadsQuery): Promise<CountOpenCommentThreadsResponseDto> {
    const open = await this.counts.openThreadCounts([props.taskId]);
    return {
      counts: [...(open.get(props.taskId) ?? [])]
        .map(([path, count]) => ({ path, open: count }))
        .toSorted((left, right) => (left.path < right.path ? -1 : 1)),
    };
  }
}
