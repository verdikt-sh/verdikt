import { Query } from "@nestjs/cqrs";

import type { ListInsightFiltersResponseDto } from "~/insights/queries/list-insight-filters/list-insight-filters.response.dto";

export interface ListInsightFiltersProps {
  member: string | null;
}

export class ListInsightFiltersQuery extends Query<ListInsightFiltersResponseDto> {
  public constructor(public readonly props: ListInsightFiltersProps) {
    super();
  }
}
