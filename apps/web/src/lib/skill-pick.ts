import type { ListedSkillLevel } from "@repo/sdk";

export interface PickedSkill {
  skill: string;
  level: ListedSkillLevel | null;
}

const LEVELS = ["project", "personal"] as const;

const PICK = /^(?:(?<level>project|personal)\/|\/)?(?<skill>[^\s/]\S*)$/u;

export function skillPickText({
  skill,
  level,
}: {
  skill: string;
  level: ListedSkillLevel;
}): string {
  return `${level}/${skill}`;
}

export function skillPickIn(text: string): PickedSkill | null {
  const { level, skill } = PICK.exec(text.trim())?.groups ?? {};
  return skill === undefined
    ? null
    : { skill, level: LEVELS.find((known) => known === level) ?? null };
}
