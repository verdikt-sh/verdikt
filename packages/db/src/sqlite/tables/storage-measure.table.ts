import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface StorageMeasureTable {
  subject: string;
  value_json: string;
  created_at: Date;
  updated_at: Date;
}

export const STORAGE_MEASURE_COLUMNS = {
  subject: { kind: "text", nullable: false, optional: false },
  value_json: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<StorageMeasureTable>;
