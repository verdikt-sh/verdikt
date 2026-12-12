import { Query } from "@nestjs/cqrs";
import type { InsightsPeriod } from "@repo/server-contract/insights.contract";

import type { GetLoadInsightsResponseDto } from "~/insights/queries/get-load-insights/get-load-insights.response.dto";

export interface GetLoadInsightsProps {
  period: InsightsPeriod;
  repo: string | null;
  member: string | null;
}

export class GetLoadInsightsQuery extends Query<GetLoadInsightsResponseDto> {
  public constructor(public readonly props: GetLoadInsightsProps) {
    super();
  }
}
