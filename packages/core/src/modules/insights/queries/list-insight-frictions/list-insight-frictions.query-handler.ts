import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListInsightFrictionsQuery } from "@repo/core/modules/insights/queries/list-insight-frictions/list-insight-frictions.query";
import type { ListInsightFrictionsResponseDto } from "@repo/core/modules/insights/queries/list-insight-frictions/list-insight-frictions.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(ListInsightFrictionsQuery)
@Injectable()
export class ListInsightFrictionsQueryHandler implements IQueryHandler<ListInsightFrictionsQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: ListInsightFrictionsQuery): Promise<ListInsightFrictionsResponseDto> {
    const { orgId, ...filters } = props;
    return this.server.callInsights({
      orgId,
      send: (insights, session) => insights.frictions(session, filters),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
