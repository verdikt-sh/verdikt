import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { Generated } from "kysely";

export interface StorageSnapshotTable {
  org_id: string;
  day: string;
  kind: string;
  bytes: string;
  count: number;
  held_bytes: Generated<string | null>;
}

export const STORAGE_SNAPSHOT_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  day: { kind: "text", nullable: false, optional: false },
  kind: { kind: "text", nullable: false, optional: false },
  bytes: { kind: "text", nullable: false, optional: false },
  count: { kind: "number", nullable: false, optional: false },
  held_bytes: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<StorageSnapshotTable>;
