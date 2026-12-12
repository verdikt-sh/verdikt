import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListInsightFiltersQuery } from "@repo/core/modules/insights/queries/list-insight-filters/list-insight-filters.query";
import type { ListInsightFiltersResponseDto } from "@repo/core/modules/insights/queries/list-insight-filters/list-insight-filters.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(ListInsightFiltersQuery)
@Injectable()
export class ListInsightFiltersQueryHandler implements IQueryHandler<ListInsightFiltersQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: ListInsightFiltersQuery): Promise<ListInsightFiltersResponseDto> {
    const { orgId } = props;
    return this.server.callInsights({
      orgId,
      send: (insights, session) => insights.filters(session),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
