import { Query } from "@nestjs/cqrs";
import type { InsightsPeriod } from "@repo/server-contract/insights.contract";

import type { GetConversationInsightsResponseDto } from "~/insights/queries/get-conversation-insights/get-conversation-insights.response.dto";

export interface GetConversationInsightsProps {
  period: InsightsPeriod;
  repo: string | null;
  member: string | null;
}

export class GetConversationInsightsQuery extends Query<GetConversationInsightsResponseDto> {
  public constructor(public readonly props: GetConversationInsightsProps) {
    super();
  }
}
