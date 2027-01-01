import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface StoragePendingRemovalTable {
  id: string;
  kind: string;
  scope: string;
  content_json: string;
  leaves_at: Date;
  waited_ms: number;
  created_at: Date;
  updated_at: Date;
}

export const STORAGE_PENDING_REMOVAL_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  kind: { kind: "text", nullable: false, optional: false },
  scope: { kind: "text", nullable: false, optional: false },
  content_json: { kind: "text", nullable: false, optional: false },
  leaves_at: { kind: "timestamp", nullable: false, optional: false },
  waited_ms: { kind: "number", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<StoragePendingRemovalTable>;
