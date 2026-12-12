import type { SkillCaller } from "@repo/core/modules/session/domain/session/session.types";
import type { SkillLevel } from "@repo/core/modules/skill/domain/skill/skill.types";

export type SkillUseCaller = SkillCaller;

export type SkillUseLevel = SkillLevel;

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
  flowSteps: number | null;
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
  flowSteps: number | null;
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
