export interface Skill {
  name: string;
  description: string | null;
}

export interface SkillFile {
  folder: string;
  text: string;
}

export type SkillLevel = "organisation" | "project" | "personal";

export interface InstalledClaudePlugin {
  key: string;
  name: string;
  githubRepository: string | null;
  skills: readonly string[];
}

export interface OrganisationPluginFacts {
  namespace: string;
  repository: string;
  skills: readonly string[];
}
