export interface Skill {
  name: string;
  description: string | null;
}

export type ListedSkillLevel = "project" | "personal";

export interface ListedSkill extends Skill {
  level: ListedSkillLevel;
}

export interface OfferedSkills {
  skills: ListedSkill[];
  outranked: ListedSkill[];
}

export interface SkillFile {
  folder: string;
  text: string;
}

export const SKILL_LEVELS = ["organisation", "project", "personal"] as const;

export type SkillLevel = (typeof SKILL_LEVELS)[number];

export interface InstalledClaudePlugin {
  key: string;
  name: string;
  skills: readonly string[];
}
