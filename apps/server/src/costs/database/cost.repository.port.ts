import type {
  CostsAppended,
  CostsForgotten,
  CostsWho,
  PulledCosts,
  SharedCostSession,
  SharedCostSlot,
} from "@repo/server-contract/costs.contract";

import type { StoredSize } from "~/storage/storage.service";

export const COST_REPOSITORY = Symbol("COST_REPOSITORY");

interface MemberCosts {
  organizationId: string;
  memberId: string;
  at: Date;
}

export interface CostsToKeep extends MemberCosts {
  slots: readonly SharedCostSlot[];
  sessions: readonly SharedCostSession[];
}

export interface CostsToForget extends MemberCosts {
  taskIds: readonly string[];
}

export interface CostWindow {
  organizationId: string;
  memberId: string;
  who: CostsWho;
  after: number;
  limit: number;
}

export interface CostRepositoryPort {
  stored(): Promise<StoredSize>;
  keep(costs: CostsToKeep): Promise<CostsAppended>;
  forget(costs: CostsToForget): Promise<CostsForgotten>;
  after(window: CostWindow): Promise<PulledCosts>;
}
