export const LONGEST_PRUNE_MS = 10 * 60_000;

export interface PruneGrant {
  organizationId: string;
  kind: string;
  policyRevision: number;
  limitRevision: number | null;
}

export interface PruneLimits {
  keep: boolean;
  maxAgeDays: number | null;
  maxBytes: number | null;
  archivedBefore: Date | null;
  grant: PruneGrant | null;
}

interface DeletedRows {
  bytes: number;
  count: number;
}

export type OnDeleted = (deleted: DeletedRows) => void;

export interface RowPrune {
  limits: PruneLimits;
  now: Date;
}

export interface RowDeletion extends RowPrune {
  onDeleted: OnDeleted;
}
