import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetLoadInsightsQuery } from "@repo/core/modules/insights/queries/get-load-insights/get-load-insights.query";
import type { GetLoadInsightsResponseDto } from "@repo/core/modules/insights/queries/get-load-insights/get-load-insights.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(GetLoadInsightsQuery)
@Injectable()
export class GetLoadInsightsQueryHandler implements IQueryHandler<GetLoadInsightsQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: GetLoadInsightsQuery): Promise<GetLoadInsightsResponseDto> {
    const { orgId, ...filters } = props;
    return this.server.callInsights({
      orgId,
      send: (insights, session) => insights.load(session, filters),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
