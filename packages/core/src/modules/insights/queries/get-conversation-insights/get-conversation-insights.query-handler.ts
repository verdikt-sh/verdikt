import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetConversationInsightsQuery } from "@repo/core/modules/insights/queries/get-conversation-insights/get-conversation-insights.query";
import type { GetConversationInsightsResponseDto } from "@repo/core/modules/insights/queries/get-conversation-insights/get-conversation-insights.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(GetConversationInsightsQuery)
@Injectable()
export class GetConversationInsightsQueryHandler implements IQueryHandler<GetConversationInsightsQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: GetConversationInsightsQuery): Promise<GetConversationInsightsResponseDto> {
    const { orgId, ...filters } = props;
    return this.server.callInsights({
      orgId,
      send: (insights, session) => insights.conversations(session, filters),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
