import type { SyncRow } from "@repo/core/libs/sync/sync-outbox";
import type {
  PushBatch,
  SyncMutation,
  SyncMutationName,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { AnsweredMutation } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.types";
import type {
  SyncFailure,
  SyncPushed,
} from "@repo/core/modules/sync/services/sync-session/sync-session.types";
import type { BlamedFailure } from "@repo/core/modules/sync/services/sync-unsent/refusal-reasons.config";

export type SendFailure =
  | { ok: false; failure: "failed"; cause: BlamedFailure }
  | { ok: false; failure: "busy"; retryAfterMs: number | null }
  | { ok: false; failure: "lost" | "unsettled" | "stopped" };

export interface PushInput {
  name: SyncMutationName;
  rows: readonly SyncRow[];
  signal?: AbortSignal | undefined;
  realigned?: boolean;
}

export interface Pushed {
  ok: true;
  lastMutationId: number;
  answers: readonly AnsweredMutation[];
  reached: number;
  replayFrom: number | null;
}

export interface AnsweredPush {
  batch: PushBatch;
  input: PushInput;
  pushed: Pushed;
  firstGiven: readonly boolean[];
}

export const STOPPED: SendFailure = { ok: false, failure: "stopped" };

export const UNSETTLED: SendFailure = { ok: false, failure: "unsettled" };

export const HALF_ANSWERED: SendFailure = {
  ok: false,
  failure: "failed",
  cause: "error",
};

const ENDED_AS: Record<
  Exclude<SyncFailure["failure"], "busy" | "failed">,
  SendFailure
> = {
  unreachable: { ok: false, failure: "lost" },
  "out-of-order": UNSETTLED,
  unauthorized: STOPPED,
  detached: STOPPED,
};

export function sendFailureOf(answer: SyncFailure): SendFailure {
  if (answer.failure === "busy") {
    return answer;
  }
  if (answer.failure === "failed") {
    return answer.cause === "stopped"
      ? STOPPED
      : { ok: false, failure: "failed", cause: answer.cause };
  }
  return ENDED_AS[answer.failure];
}

export function pairedAnswers(
  mutations: readonly SyncMutation[],
  { results }: SyncPushed,
): AnsweredMutation[] | null {
  const byId = new Map(results.map((result) => [result.id, result]));
  const answers = mutations.flatMap((mutation) => {
    const result = byId.get(mutation.id);
    return result === undefined ? [] : [{ ...mutation, ...result }];
  });
  return answers.length === mutations.length ? answers : null;
}
