import type { ServerCallFailure } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { UnsentReason } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import {
  SYNC_REFUSAL_CODES,
  type SyncRefusalCode,
} from "@repo/server-contract/errors";

const REASONS: Record<SyncRefusalCode, UnsentReason> = {
  [SYNC_REFUSAL_CODES.UNKNOWN_MUTATION]: "not-understood",
  [SYNC_REFUSAL_CODES.INVALID_ARGUMENTS]: "invalid",
  [SYNC_REFUSAL_CODES.NOT_OWNER]: "not-owner",
  [SYNC_REFUSAL_CODES.PARENT_NOT_FOUND]: "parent-missing",
  [SYNC_REFUSAL_CODES.BLOB_NOT_FOUND]: "content-missing",
};

export type BlamedFailure = Exclude<ServerCallFailure, "stopped">;

export const FAILURE_REASONS: Record<BlamedFailure, UnsentReason> = {
  timeout: "timeout",
  error: "server-error",
  rejected: "rejected",
};

function isKnown(code: string): code is SyncRefusalCode {
  return code in REASONS;
}

export function refusalReasonOf(code: string | null): UnsentReason {
  return code !== null && isKnown(code) ? REASONS[code] : "not-understood";
}
