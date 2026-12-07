import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import type {
  DocumentUpload,
  PullWindow,
  PushBatch,
  PushedMutation,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  SyncLinkFacts,
  SyncProgress,
} from "@repo/core/modules/sync/domain/sync-status/sync-status.types";

export type SyncMode = "solo" | "organisation";

export type SyncSnapshot =
  | { mode: "solo"; identity: WriteIdentity; unreadable: false }
  | {
      mode: "organisation";
      identity: WriteIdentity | null;
      unreadable: false;
    }
  | { mode: "organisation"; identity: null; unreadable: true };

export interface SyncPushInput {
  identity: WriteIdentity;
  batch: PushBatch;
}

export interface SyncPullInput {
  identity: WriteIdentity;
  window: PullWindow;
}

export interface SyncDocumentPutInput {
  identity: WriteIdentity;
  upload: DocumentUpload;
}

export interface SyncDocumentsInput {
  identity: WriteIdentity;
  taskId: string;
}

export interface SyncDocumentReadInput {
  identity: WriteIdentity;
  id: string;
}

export type SyncPushed = {
  lastMutationId: number;
  results: readonly PushedMutation[];
  reached: number;
};

export type SyncAnswer<Value> =
  | { ok: true; value: Value }
  | { ok: false; failure: "unreachable" | "unauthorized" | "detached" }
  | { ok: false; failure: "busy"; retryAfterMs: number | null }
  | { ok: false; failure: "out-of-order"; lastMutationId: number };

export type SyncFailure = Exclude<SyncAnswer<never>, { ok: true }>;

export type SyncSessionStatus = SyncLinkFacts & { played: SyncProgress | null };
