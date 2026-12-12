interface UsedSkill {
  skill: string;
  level: "organisation" | "project";
  uses: number;
  members: number;
  byPerson: number;
  byFlow: number;
  byAgent: number;
}

export interface StartedFlow {
  flow: string;
  steps: number | null;
  starts: number;
  members: number;
  reachedLast: number;
}

export interface GetSkillInsightsResponseDto {
  skills: UsedSkill[];
  flows: StartedFlow[];
}
