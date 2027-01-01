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

export type SyncMutationName =
  | "task.save"
  | "commentThread.save"
  | "commentThread.resolve"
  | "comment.save"
  | "document.save"
  | "taskActivity.save"
  | "automation.save"
  | "task.label"
  | "labelName.save";

export type SyncMutation = {
  id: number;
  name: SyncMutationName;
  args: Readonly<Record<string, unknown>>;
};

export type PushBatch = {
  clientId: string;
  mutations: readonly SyncMutation[];
};

export type PushOutcome = "applied" | "already-applied" | "refused";

export type PushedMutation = {
  id: number;
  outcome: PushOutcome;
  code: string | null;
};

export type PushAnswer =
  | {
      kind: "pushed";
      lastMutationId: number;
      results: readonly PushedMutation[];
      reached: number;
    }
  | { kind: "out-of-order"; lastMutationId: number };
