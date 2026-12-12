import { Query } from "@nestjs/cqrs";
import type { InsightsPeriod } from "@repo/server-contract/insights.contract";

import type { GetSkillInsightsResponseDto } from "~/insights/queries/get-skill-insights/get-skill-insights.response.dto";

export interface GetSkillInsightsProps {
  period: InsightsPeriod;
  repo: string | null;
  member: string | null;
  level: "organisation" | "project" | null;
  caller: "person" | "flow" | "agent" | null;
}

export class GetSkillInsightsQuery extends Query<GetSkillInsightsResponseDto> {
  public constructor(public readonly props: GetSkillInsightsProps) {
    super();
  }
}
