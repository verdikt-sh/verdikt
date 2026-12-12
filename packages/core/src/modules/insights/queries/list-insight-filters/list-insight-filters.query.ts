import { Query } from "@nestjs/cqrs";
import type { ListInsightFiltersResponseDto } from "@repo/core/modules/insights/queries/list-insight-filters/list-insight-filters.response.dto";

export interface ListInsightFiltersProps {
  orgId: string;
}

export class ListInsightFiltersQuery extends Query<ListInsightFiltersResponseDto> {
  public constructor(public readonly props: ListInsightFiltersProps) {
    super();
  }
}
