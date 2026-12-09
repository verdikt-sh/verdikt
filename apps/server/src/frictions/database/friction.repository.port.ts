export const FRICTION_REPOSITORY = Symbol("FRICTION_REPOSITORY");

export interface MemberFriction {
  memberId: string;
  id: string;
  orgId: string;
  taskId: string;
  sessionId: string;
  repoName: string;
  repoRemote: string | null;
  sentence: string;
  model: string | null;
  claudeCodeVersion: string | null;
  reportedAt: Date;
  receivedAt: Date;
}

export interface FrictionRepositoryPort {
  insertMany(frictions: readonly MemberFriction[]): Promise<number>;
}
