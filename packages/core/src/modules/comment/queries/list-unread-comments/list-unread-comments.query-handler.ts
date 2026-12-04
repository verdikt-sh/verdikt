import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListUnreadCommentsQuery } from "@repo/core/modules/comment/queries/list-unread-comments/list-unread-comments.query";
import type { ListUnreadCommentsResponseDto } from "@repo/core/modules/comment/queries/list-unread-comments/list-unread-comments.response.dto";
import { CommentReadService } from "@repo/core/modules/comment/services/comment-read/comment-read.service";

@QueryHandler(ListUnreadCommentsQuery)
@Injectable()
export class ListUnreadCommentsQueryHandler implements IQueryHandler<ListUnreadCommentsQuery> {
  public constructor(private readonly reads: CommentReadService) {}

  public async execute(): Promise<ListUnreadCommentsResponseDto> {
    return { threads: await this.reads.unread() };
  }
}
