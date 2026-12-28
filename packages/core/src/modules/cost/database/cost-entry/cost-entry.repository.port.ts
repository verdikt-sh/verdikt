import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { CostEntryAggregate } from "@repo/core/modules/cost/domain/cost-entry/cost-entry.aggregate";
import type {
  CostGap,
  LeftConversation,
} from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";
import type {
  CostOwner,
  CostSpace,
} from "@repo/core/modules/cost/domain/cost-place/cost-place.types";

export const COST_ENTRY_REPOSITORY = Symbol("COST_ENTRY_REPOSITORY");

export interface CostRecording {
  entries: readonly CostEntryAggregate[];
  spaces: readonly CostSpace[];
  reads: readonly { conversationFile: string; cursor: string; at: Date }[];
}

export interface CostSettling {
  at: Date;
  read: readonly string[];
  spaces: readonly CostSpace[];
  gaps: readonly CostGap[];
  closed: readonly { sessionId: string; conversationId: string }[];
}

export interface CostsTakenBack {
  orgId: string;
  taskIds: readonly string[];
  to: CostOwner;
}

export interface CostEntryRepositoryPort extends RepositoryPort<CostEntryAggregate> {
  findByIds(ids: readonly AggregateID[]): Promise<CostEntryAggregate[]>;
  findUnpriced(page: {
    after: AggregateID;
    limit: number;
  }): Promise<CostEntryAggregate[]>;
  record(recording: CostRecording): Promise<void>;
  settle(settling: CostSettling): Promise<void>;
  noteLeft(left: LeftConversation): Promise<void>;
  moveTask(taskId: string, to: CostOwner): Promise<void>;
  takeBack(costs: CostsTakenBack): Promise<void>;
  leaveOrganisation(orgId: string, to: CostOwner): Promise<void>;
}
