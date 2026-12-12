import { Query } from "@nestjs/cqrs";
import type { InsightsSkillsFilters } from "@repo/core/modules/insights/domain/insights/insights.types";
import type { GetSkillInsightsResponseDto } from "@repo/core/modules/insights/queries/get-skill-insights/get-skill-insights.response.dto";

export interface GetSkillInsightsProps extends InsightsSkillsFilters {
  orgId: string;
}

export class GetSkillInsightsQuery extends Query<GetSkillInsightsResponseDto> {
  public constructor(public readonly props: GetSkillInsightsProps) {
    super();
  }
}
