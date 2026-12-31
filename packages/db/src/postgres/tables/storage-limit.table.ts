import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface StorageLimitTable {
  org_id: string;
  max_bytes: string | null;
  revision: number;
  updated_at: Date;
  updated_by: string;
  pending_max_bytes: string | null;
  pending_at: Date | null;
}

export const STORAGE_LIMIT_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  max_bytes: { kind: "text", nullable: true, optional: true },
  revision: { kind: "number", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
  updated_by: { kind: "text", nullable: false, optional: false },
  pending_max_bytes: { kind: "text", nullable: true, optional: true },
  pending_at: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<StorageLimitTable>;
