import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface StorageHoldTable {
  org_id: string;
  mark: string;
  held_since: Date | null;
  held_until: Date | null;
}

export const STORAGE_HOLD_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  mark: { kind: "text", nullable: false, optional: false },
  held_since: { kind: "timestamp", nullable: true, optional: true },
  held_until: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<StorageHoldTable>;
