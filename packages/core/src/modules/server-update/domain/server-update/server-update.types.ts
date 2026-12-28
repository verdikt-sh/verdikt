import type { BreakingChanges } from "@repo/core/modules/release/domain/breaking-changes/breaking-changes.types";
import type {
  ServerUpdateFailure,
  ServerUpdateWay,
} from "@repo/core/modules/server/domain/server/server-update.types";

export type UpdatePhase = "updating" | "migrating" | "done" | "failed" | "late";

export interface ServerUpdateProgress {
  from: string;
  to: string;
  phase: UpdatePhase;
  failure: ServerUpdateFailure | null;
  isWatched: boolean;
}

export interface OfferedServerRelease {
  version: string;
  url: string;
  breaking: BreakingChanges;
  outdatedDevices: number | null;
}

export interface OrganisationServerUpdate {
  orgId: string;
  organisation: string;
  version: string | null;
  way: ServerUpdateWay | "unknown";
  offered: OfferedServerRelease | null;
  progress: ServerUpdateProgress | null;
}
