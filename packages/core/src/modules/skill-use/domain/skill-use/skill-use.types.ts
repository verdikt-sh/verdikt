export type SkillUseCaller = "person" | "flow" | "agent";

export type SkillUseLevel = "organisation" | "project" | "personal";

export interface SkillUse {
  id: string;
  at: Date;
  member: string;
  org: string;
  skill: string;
  level: SkillUseLevel;
  caller: SkillUseCaller;
  flow: string | null;
  flowLevel: SkillUseLevel | null;
  flowRun: string | null;
  flowStep: number | null;
  repo: string | null;
  task: string;
  session: string;
  conversation: string | null;
  model: string | null;
  effort: string | null;
}

export type SharedSkillUseLevel = Exclude<SkillUseLevel, "personal">;

export interface SharedSkillUse {
  id: string;
  at: string;
  skill: string;
  level: SharedSkillUseLevel;
  caller: SkillUseCaller;
  flow: string | null;
  flowLevel: SharedSkillUseLevel | null;
  flowRun: string | null;
  flowStep: number | null;
  repo: string | null;
  task: string;
  session: string;
  conversation: string | null;
  model: string | null;
  effort: string | null;
}

export interface SharingScope {
  orgId: string;
  taskOrgId: string | null;
}
