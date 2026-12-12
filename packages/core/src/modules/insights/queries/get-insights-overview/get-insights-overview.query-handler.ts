import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetInsightsOverviewQuery } from "@repo/core/modules/insights/queries/get-insights-overview/get-insights-overview.query";
import type { GetInsightsOverviewResponseDto } from "@repo/core/modules/insights/queries/get-insights-overview/get-insights-overview.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(GetInsightsOverviewQuery)
@Injectable()
export class GetInsightsOverviewQueryHandler implements IQueryHandler<GetInsightsOverviewQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: GetInsightsOverviewQuery): Promise<GetInsightsOverviewResponseDto> {
    const { orgId, ...filters } = props;
    return this.server.callInsights({
      orgId,
      send: (insights, session) => insights.overview(session, filters),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
