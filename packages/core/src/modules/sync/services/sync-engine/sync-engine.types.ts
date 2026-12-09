import type { SyncOutbox, SyncRow } from "@repo/core/libs/sync/sync-outbox";
import type {
  PushedMutation,
  SyncMutationName,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";

export interface Carried {
  rows: readonly SyncRow[];
  refused: number;
}

export interface PushInput {
  name: SyncMutationName;
  rows: readonly SyncRow[];
  realign?: boolean;
}

export interface Pushed {
  lastMutationId: number;
  outcomes: readonly PushedMutation["outcome"][];
  applied: boolean;
  reached: number;
}

export interface UploadPageInput {
  outbox: SyncOutbox;
  rows: readonly SyncRow[];
}

export interface UploadedPage {
  passed: readonly SyncRow[];
  counted: number;
}

export function refusedIds(
  rows: readonly SyncRow[],
  pushed: Pushed | null,
): string[] {
  return rows
    .filter((_row, index) => pushed?.outcomes[index] === "refused")
    .map(({ id }) => id);
}
