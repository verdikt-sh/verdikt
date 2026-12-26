import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { HasMemberCommentsQuery } from "@repo/core/modules/comment/queries/has-member-comments/has-member-comments.query";
import type { HasMemberCommentsResponseDto } from "@repo/core/modules/comment/queries/has-member-comments/has-member-comments.response.dto";
import { CommentCountService } from "@repo/core/modules/comment/services/comment-count/comment-count.service";

@QueryHandler(HasMemberCommentsQuery)
@Injectable()
export class HasMemberCommentsQueryHandler implements IQueryHandler<HasMemberCommentsQuery> {
  public constructor(private readonly counts: CommentCountService) {}

  public async execute({
    props,
  }: HasMemberCommentsQuery): Promise<HasMemberCommentsResponseDto> {
    return {
      memberComments: await this.counts.hasMemberComments(props.taskId),
    };
  }
}
