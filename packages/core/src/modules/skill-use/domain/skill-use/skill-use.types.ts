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

export interface FlowStepStart {
  id: string;
  at: Date;
  member: string;
  org: string;
  flow: string;
  flowLevel: SkillUseLevel;
  run: string;
  task: string;
  step: number;
  steps: number;
  repo: string | null;
}

export interface SharedFlowStepStart {
  id: string;
  at: string;
  flow: string;
  flowLevel: SharedSkillUseLevel;
  run: string;
  task: string;
  step: number;
  steps: number;
  repo: string | null;
}

export type SkillUseEntry =
  | { kind: "skill use"; use: SkillUse }
  | { kind: "flow step start"; start: FlowStepStart };

export interface SharingScope {
  orgId: string;
  taskOrgId: string | null;
}
