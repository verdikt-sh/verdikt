import type { SyncTable } from "@repo/core/libs/sync/sync-table";

export type SyncChange = {
  seq: number;
  table: SyncTable;
  row: Readonly<Record<string, unknown>>;
};

export type SyncEpoch = { id: string; seq: number };

export type PullSeen = { clientId: string; epoch: SyncEpoch | null };

export type PullWindowInput = {
  after: number;
  limit: number;
  seen?: PullSeen | undefined;
};

export type SyncHistory = {
  epoch: SyncEpoch;
  follows: boolean;
  lastMutationId: number;
};

export type PullResult = {
  changes: readonly SyncChange[];
  cursor: number;
  reached: number;
  more: boolean;
  directory: number | null;
  storage: number | null;
  history: SyncHistory | null;
};
