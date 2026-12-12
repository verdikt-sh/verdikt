import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetCommentInsightsQuery } from "@repo/core/modules/insights/queries/get-comment-insights/get-comment-insights.query";
import type { GetCommentInsightsResponseDto } from "@repo/core/modules/insights/queries/get-comment-insights/get-comment-insights.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(GetCommentInsightsQuery)
@Injectable()
export class GetCommentInsightsQueryHandler implements IQueryHandler<GetCommentInsightsQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: GetCommentInsightsQuery): Promise<GetCommentInsightsResponseDto> {
    const { orgId, ...filters } = props;
    return this.server.callInsights({
      orgId,
      send: (insights, session) => insights.comments(session, filters),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
