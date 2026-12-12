import { Query } from "@nestjs/cqrs";
import type { InsightsFilters } from "@repo/core/modules/insights/domain/insights/insights.types";
import type { GetCommentInsightsResponseDto } from "@repo/core/modules/insights/queries/get-comment-insights/get-comment-insights.response.dto";

export interface GetCommentInsightsProps extends InsightsFilters {
  orgId: string;
}

export class GetCommentInsightsQuery extends Query<GetCommentInsightsResponseDto> {
  public constructor(public readonly props: GetCommentInsightsProps) {
    super();
  }
}
