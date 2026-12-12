import { Query } from "@nestjs/cqrs";
import type { InsightsFrictionsFilters } from "@repo/core/modules/insights/domain/insights/insights.types";
import type { ListInsightFrictionsResponseDto } from "@repo/core/modules/insights/queries/list-insight-frictions/list-insight-frictions.response.dto";

export interface ListInsightFrictionsProps extends InsightsFrictionsFilters {
  orgId: string;
}

export class ListInsightFrictionsQuery extends Query<ListInsightFrictionsResponseDto> {
  public constructor(public readonly props: ListInsightFrictionsProps) {
    super();
  }
}
