import type {
  SyncHistory,
  SyncSeen,
} from "@repo/server-contract/sync.contract";

export const SYNC_EPOCH_REPOSITORY = Symbol("SYNC_EPOCH_REPOSITORY");

export interface EpochToOpen {
  organizationId: string;
  id: string;
  at: Date;
}

export interface HistoryAsked {
  organizationId: string;
  memberId: string;
  seen: SyncSeen;
}

export interface SyncEpochRepositoryPort {
  open(epoch: EpochToOpen): Promise<void>;
  history(asked: HistoryAsked): Promise<SyncHistory | null>;
}
