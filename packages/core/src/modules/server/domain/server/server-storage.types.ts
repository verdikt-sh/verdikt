import type { ForbiddenRefusal } from "@repo/core/modules/server/domain/server/server-answer.types";
import type {
  InsightsDisk,
  InsightsFilters,
} from "@repo/core/modules/server/domain/server/server-insights.types";
import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";

export type InsightsStorageFilters = Pick<InsightsFilters, "period">;

export type WhenFull = "delete" | "stop";

export interface StoragePolicyRules {
  keep: boolean;
  maxAgeDays: number | null;
  afterArchiveDays: number | null;
  maxBytes: number | null;
  whenFull: WhenFull;
}

export interface CurrentStoragePolicy extends StoragePolicyRules {
  revision: number;
}

export interface StoragePendingDeletion {
  effectiveAt: string;
  bytes: number;
  count: number;
  replaces: StoragePolicyRules;
}

export interface StorageLimit {
  maxBytes: number | null;
  percent: number | null;
  runningOut: boolean;
  revision: number;
  pending: {
    effectiveAt: string;
    bytes: number;
    replaces: number | null;
  } | null;
}

export interface InsightsStorage {
  total: number;
  disk: InsightsDisk | null;
  perMonth: number | null;
  curve: { day: string; bytes: number }[];
  kinds: {
    kind: string;
    bytes: number;
    count: number;
    percent: number | null;
    runningOut: boolean;
    policy: CurrentStoragePolicy;
    heldBytes: number | null;
    canStop: boolean;
    pending: StoragePendingDeletion | null;
  }[];
  fixedKinds: { kind: string; bytes: number; count: number }[];
  limit: StorageLimit | null;
  heldUntil: string | null;
}

export type PrunableKind =
  | "conversations"
  | "documents"
  | "comments"
  | "frictions"
  | "skill-uses"
  | "load"
  | "replaced-documents";

export interface StoragePolicyLimits extends StoragePolicyRules {
  kind: PrunableKind;
}

export interface StoragePolicyChange extends StoragePolicyLimits {
  confirmed: boolean;
  revision: number;
}

export interface StoragePolicyUndo {
  kind: PrunableKind;
  revision: number;
}

export interface StoragePolicyPreview {
  bytes: number;
  count: number;
  revision: number;
  heldBytes: number | null;
  effectiveAt: string | null;
}

export interface StoragePolicies {
  kinds: (StoragePolicyRules & {
    kind: string;
    pending: { effectiveAt: string; replaces: StoragePolicyRules } | null;
  })[];
  limit: {
    maxBytes: number | null;
    pending: { effectiveAt: string; replaces: number | null } | null;
  };
  heldUntil: string | null;
  now: string;
}

export interface StoragePolicySet {
  revision: number;
  effectiveAt: string | null;
}

export interface StorageLimitChange {
  maxBytes: number | null;
  revision: number;
}

export interface StorageLimitPreview {
  bytes: number;
  effectiveAt: string | null;
}

export interface StorageLimitSet {
  revision: number;
}

export type StoredTaskState =
  | "open"
  | "archived-under-90-days"
  | "archived-over-90-days"
  | "unknown";

interface StoredShare {
  bytes: number;
  count: number;
}

interface MemberShare extends StoredShare {
  memberId: string | null;
  name: string | null;
}

interface RepoShare extends StoredShare {
  repo: string | null;
}

interface TaskStateShare extends StoredShare {
  state: StoredTaskState;
}

export interface StorageBreakdown {
  byMember: MemberShare[];
  byRepo: RepoShare[];
  byTaskState: TaskStateShare[];
}

export interface StorageAlert {
  subject: string;
  bytes: number;
  limit: number;
  percent: number;
  perMonth: number | null;
  fullInDays: number | null;
  since: string;
  whenFull: WhenFull;
}

export interface StorageStatus {
  runningOut: boolean;
  since: string | null;
  detail: StorageAlert[] | null;
  pending: { subject: string; bytes: number; effectiveAt: string }[];
}

export type SetStoragePolicyRefusal =
  | ForbiddenRefusal
  | "confirmation-needed"
  | "policy-changed";

export type UndoStoragePolicyRefusal =
  | ForbiddenRefusal
  | "nothing-pending"
  | "policy-changed";

export type SetStorageLimitRefusal = ForbiddenRefusal | "policy-changed";

export interface ServerStoragePort {
  read(
    session: SessionKey,
    filters: InsightsStorageFilters,
  ): Promise<ServerAnswer<InsightsStorage, ForbiddenRefusal>>;
  status(session: SessionKey): Promise<ServerAnswer<StorageStatus>>;
  policies(session: SessionKey): Promise<ServerAnswer<StoragePolicies>>;
  previewPolicy(
    session: SessionKey,
    limits: StoragePolicyLimits,
  ): Promise<ServerAnswer<StoragePolicyPreview, ForbiddenRefusal>>;
  setPolicy(
    session: SessionKey,
    change: StoragePolicyChange,
  ): Promise<ServerAnswer<StoragePolicySet, SetStoragePolicyRefusal>>;
  undoPolicy(
    session: SessionKey,
    undo: StoragePolicyUndo,
  ): Promise<ServerAnswer<StoragePolicySet, UndoStoragePolicyRefusal>>;
  previewLimit(
    session: SessionKey,
    maxBytes: number | null,
  ): Promise<ServerAnswer<StorageLimitPreview, ForbiddenRefusal>>;
  setLimit(
    session: SessionKey,
    change: StorageLimitChange,
  ): Promise<ServerAnswer<StorageLimitSet, SetStorageLimitRefusal>>;
  breakdown(
    session: SessionKey,
  ): Promise<ServerAnswer<StorageBreakdown, ForbiddenRefusal>>;
}
