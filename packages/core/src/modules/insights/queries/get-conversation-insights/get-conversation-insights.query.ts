import { Query } from "@nestjs/cqrs";
import type { InsightsFilters } from "@repo/core/modules/insights/domain/insights/insights.types";
import type { GetConversationInsightsResponseDto } from "@repo/core/modules/insights/queries/get-conversation-insights/get-conversation-insights.response.dto";

export interface GetConversationInsightsProps extends InsightsFilters {
  orgId: string;
}

export class GetConversationInsightsQuery extends Query<GetConversationInsightsResponseDto> {
  public constructor(public readonly props: GetConversationInsightsProps) {
    super();
  }
}
