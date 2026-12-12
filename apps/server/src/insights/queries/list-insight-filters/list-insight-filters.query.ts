import { Query } from "@nestjs/cqrs";

import type { ListInsightFiltersResponseDto } from "~/insights/queries/list-insight-filters/list-insight-filters.response.dto";

export class ListInsightFiltersQuery extends Query<ListInsightFiltersResponseDto> {}
