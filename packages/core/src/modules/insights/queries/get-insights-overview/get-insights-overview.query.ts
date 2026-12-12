import { Query } from "@nestjs/cqrs";
import type { InsightsFilters } from "@repo/core/modules/insights/domain/insights/insights.types";
import type { GetInsightsOverviewResponseDto } from "@repo/core/modules/insights/queries/get-insights-overview/get-insights-overview.response.dto";

export interface GetInsightsOverviewProps extends InsightsFilters {
  orgId: string;
}

export class GetInsightsOverviewQuery extends Query<GetInsightsOverviewResponseDto> {
  public constructor(public readonly props: GetInsightsOverviewProps) {
    super();
  }
}
