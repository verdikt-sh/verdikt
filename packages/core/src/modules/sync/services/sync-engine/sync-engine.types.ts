import type { SyncOutbox, SyncRow } from "@repo/core/libs/sync/sync-outbox";
import type {
  PushBatch,
  PushedMutation,
  SyncMutation,
  SyncMutationName,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { AnsweredMutation } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.types";
import type { SyncPushed } from "@repo/core/modules/sync/services/sync-session/sync-session.types";

export interface Carried {
  rows: readonly SyncRow[];
  refused: number;
}

export interface PushInput {
  name: SyncMutationName;
  rows: readonly SyncRow[];
  realigned?: boolean;
}

export interface PushAnswered {
  mutations: readonly SyncMutation[];
  value: SyncPushed;
}

export interface Pushed {
  lastMutationId: number;
  outcomes: readonly PushedMutation["outcome"][];
  applied: boolean;
  reached: number;
}

export interface AnsweredPush {
  batch: PushBatch;
  rows: readonly SyncRow[];
  answered: readonly AnsweredMutation[];
  pushed: Pushed;
  firstGiven: readonly boolean[];
  realigned: boolean;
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

export type PairedAnswers =
  | { ok: true; answered: AnsweredMutation[] }
  | { ok: false; unanswered: number };

export function pairedAnswers({
  mutations,
  value,
}: PushAnswered): PairedAnswers {
  const byId = new Map(value.results.map((result) => [result.id, result]));
  const answered: AnsweredMutation[] = [];
  for (const mutation of mutations) {
    const result = byId.get(mutation.id);
    if (result === undefined) {
      return { ok: false, unanswered: mutation.id };
    }
    answered.push({ ...mutation, ...result });
  }
  return { ok: true, answered };
}
