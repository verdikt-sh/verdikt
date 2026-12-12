import { Query } from "@nestjs/cqrs";
import type { InsightsPeriod } from "@repo/server-contract/insights.contract";

import type { GetCommentInsightsResponseDto } from "~/insights/queries/get-comment-insights/get-comment-insights.response.dto";

export interface GetCommentInsightsProps {
  period: InsightsPeriod;
  repo: string | null;
  member: string | null;
}

export class GetCommentInsightsQuery extends Query<GetCommentInsightsResponseDto> {
  public constructor(public readonly props: GetCommentInsightsProps) {
    super();
  }
}
