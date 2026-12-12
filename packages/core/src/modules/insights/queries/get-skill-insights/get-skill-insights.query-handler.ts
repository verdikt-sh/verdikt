import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetSkillInsightsQuery } from "@repo/core/modules/insights/queries/get-skill-insights/get-skill-insights.query";
import type { GetSkillInsightsResponseDto } from "@repo/core/modules/insights/queries/get-skill-insights/get-skill-insights.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(GetSkillInsightsQuery)
@Injectable()
export class GetSkillInsightsQueryHandler implements IQueryHandler<GetSkillInsightsQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: GetSkillInsightsQuery): Promise<GetSkillInsightsResponseDto> {
    const { orgId, ...filters } = props;
    return this.server.callInsights({
      orgId,
      send: (insights, session) => insights.skills(session, filters),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
