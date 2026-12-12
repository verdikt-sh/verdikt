import { Query } from "@nestjs/cqrs";
import type { InsightsPeriod } from "@repo/server-contract/insights.contract";

import type { ListInsightFrictionsResponseDto } from "~/insights/queries/list-insight-frictions/list-insight-frictions.response.dto";

export interface ListInsightFrictionsProps {
  period: InsightsPeriod;
  repo: string | null;
  member: string | null;
  search: string;
}

export class ListInsightFrictionsQuery extends Query<ListInsightFrictionsResponseDto> {
  public constructor(public readonly props: ListInsightFrictionsProps) {
    super();
  }
}
