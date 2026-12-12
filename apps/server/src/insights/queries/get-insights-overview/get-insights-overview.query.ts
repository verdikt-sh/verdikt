import { Query } from "@nestjs/cqrs";
import type { InsightsPeriod } from "@repo/server-contract/insights.contract";

import type { GetInsightsOverviewResponseDto } from "~/insights/queries/get-insights-overview/get-insights-overview.response.dto";

export interface GetInsightsOverviewProps {
  period: InsightsPeriod;
  repo: string | null;
  member: string | null;
}

export class GetInsightsOverviewQuery extends Query<GetInsightsOverviewResponseDto> {
  public constructor(public readonly props: GetInsightsOverviewProps) {
    super();
  }
}
