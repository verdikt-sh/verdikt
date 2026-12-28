export const SKILL_USE_REPOSITORY = Symbol("SKILL_USE_REPOSITORY");

export interface ReceivedSkillUse {
  id: string;
  at: Date;
  skill: string;
  level: string;
  caller: string;
  flow: string | null;
  flowLevel: string | null;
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

export interface KeptSkillUses {
  organizationId: string;
  memberId: string;
  uses: readonly ReceivedSkillUse[];
  at: Date;
}

export interface SkillUseRepositoryPort {
  insertMany(kept: KeptSkillUses): Promise<number>;
}
