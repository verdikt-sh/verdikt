import { Query } from "@nestjs/cqrs";
import type { InsightsFilters } from "@repo/core/modules/insights/domain/insights/insights.types";
import type { GetLoadInsightsResponseDto } from "@repo/core/modules/insights/queries/get-load-insights/get-load-insights.response.dto";

export interface GetLoadInsightsProps extends InsightsFilters {
  orgId: string;
}

export class GetLoadInsightsQuery extends Query<GetLoadInsightsResponseDto> {
  public constructor(public readonly props: GetLoadInsightsProps) {
    super();
  }
}
