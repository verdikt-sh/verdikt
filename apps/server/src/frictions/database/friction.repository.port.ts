import type {
  RowDeletion,
  RowPrune,
  StoredShare,
  StoredSize,
} from "~/storage/storage.service";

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
  agent: string | null;
  agentVersion: string | null;
  reportedAt: Date;
  receivedAt: Date;
}

export interface FrictionFilters {
  orgId: string;
  since: Date;
  until: Date | null;
  repoName: string | null;
  memberId: string | null;
  search: string;
}

export type ReadFriction = Pick<
  MemberFriction,
  "id" | "memberId" | "taskId" | "repoName" | "sentence" | "reportedAt"
>;

export interface FrictionRepositoryPort {
  insertMany(frictions: readonly MemberFriction[]): Promise<number>;
  page(filters: FrictionFilters, limit: number): Promise<ReadFriction[]>;
  count(filters: FrictionFilters): Promise<number>;
  repoNames(orgId: string, memberId: string | null): Promise<string[]>;
  stored(orgId: string): Promise<StoredSize>;
  shares(orgId: string): Promise<StoredShare[]>;
  leaving(orgId: string, prune: RowPrune): Promise<StoredSize>;
  deleteLeaving(orgId: string, prune: RowDeletion): Promise<void>;
}
