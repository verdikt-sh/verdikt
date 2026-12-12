import { Query } from "@nestjs/cqrs";
import type { InsightsStorageFilters } from "@repo/core/modules/insights/domain/insights/insights.types";
import type { GetStorageInsightsResponseDto } from "@repo/core/modules/insights/queries/get-storage-insights/get-storage-insights.response.dto";

export interface GetStorageInsightsProps extends InsightsStorageFilters {
  orgId: string;
}

export class GetStorageInsightsQuery extends Query<GetStorageInsightsResponseDto> {
  public constructor(public readonly props: GetStorageInsightsProps) {
    super();
  }
}
