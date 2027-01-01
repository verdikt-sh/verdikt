import type { MoveStatus } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type { MoveReason } from "@repo/core/modules/device-storage/domain/device-storage/move-reason.catalog";
import type {
  StoragePolicies,
  StorageStatus,
} from "@repo/core/modules/server/domain/server/server-storage.types";

export type MovedKind = MoveStatus["kind"];

export interface ProvenFile {
  path: string | null;
  bytes: number;
  hash: string;
  sentHash: string;
  isDatabase: boolean;
  source: { size: number; mtimeMs: number };
}

export type { MoveReason, StoragePolicies, StorageStatus };

export interface ServerCopyProof {
  copyId: string;
  contents: string;
  bytes: number;
  files: number;
  isMasked: boolean;
}

export type ProofOutcome =
  | { kind: "proven"; proof: ServerCopyProof; files: readonly ProvenFile[] }
  | { kind: "refused"; reason: MoveReason };

export interface StandingFacts {
  isArchived: boolean;
  isRunning: boolean;
  isPersonal: boolean;
  agentContinues: boolean;
  sends: boolean;
  sendsRest: boolean;
  isReachable: boolean;
  isKeptByServer: boolean;
  serverDeletesAt: number | null;
  leavesAt: number;
}

export interface MoveFacts extends StandingFacts {
  outcome: ProofOutcome;
}

export type StorageMoveState = "staying" | "waiting" | "leaving" | "moved";
