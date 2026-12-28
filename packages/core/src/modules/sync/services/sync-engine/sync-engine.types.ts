import type { Nudge } from "@repo/core/libs/async/nudge";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";

export interface SyncRun {
  orgId: string;
  signal: AbortSignal;
  nudge: Nudge;
}

export interface SyncPass extends SyncRun {
  organisation: SyncOrganisationAggregate;
  cut(): void;
}

export function isStopped({ aborted }: AbortSignal): boolean {
  return aborted;
}
