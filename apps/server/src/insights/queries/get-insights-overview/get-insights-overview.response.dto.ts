import type { InsightFriction } from "~/insights/queries/list-insight-frictions/list-insight-frictions.response.dto";

interface OverviewTile {
  current: number;
  previous: number;
}

export interface GetInsightsOverviewResponseDto {
  tiles: Record<
    "skillUses" | "flowStarts" | "frictions" | "conversations" | "comments",
    OverviewTile
  >;
  perDay: { day: string; uses: number }[];
  topSkills: {
    skill: string;
    level: "organisation" | "project";
    uses: number;
  }[];
  latestFrictions: InsightFriction[];
  stored: {
    bytes: number;
    disk: { total: number; free: number } | null;
  } | null;
}
