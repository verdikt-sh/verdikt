import type {
  PushedMutation,
  SyncMutation,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";

export interface RefusalNotice {
  orgId: string;
  title: string | null;
  refusals: number;
}

export interface PendingNotice {
  taskId: string | null;
  notice: RefusalNotice;
}

export type AnsweredMutation = SyncMutation & PushedMutation;

export interface WatchRefusalNoticesOptions {
  signal?: AbortSignal | undefined;
}
