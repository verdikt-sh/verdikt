import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface StorageMoveTable {
  id: string;
  kind: string;
  item_id: string;
  org_id: string;
  task_id: string;
  name: string;
  bytes: number;
  state: string;
  reason: string | null;
  proof_json: string | null;
  rolled_back_at: Date | null;
  leaves_at: Date | null;
  moved_at: Date | null;
  told_copy_id: string | null;
  agent_files: string;
  is_lost: boolean;
  looked_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export const STORAGE_MOVE_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  kind: { kind: "text", nullable: false, optional: false },
  item_id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  name: { kind: "text", nullable: false, optional: false },
  bytes: { kind: "number", nullable: false, optional: false },
  state: { kind: "text", nullable: false, optional: false },
  reason: { kind: "text", nullable: true, optional: true },
  proof_json: { kind: "text", nullable: true, optional: true },
  rolled_back_at: { kind: "timestamp", nullable: true, optional: true },
  leaves_at: { kind: "timestamp", nullable: true, optional: true },
  moved_at: { kind: "timestamp", nullable: true, optional: true },
  told_copy_id: { kind: "text", nullable: true, optional: true },
  agent_files: { kind: "text", nullable: false, optional: false },
  is_lost: { kind: "boolean", nullable: false, optional: false },
  looked_at: { kind: "timestamp", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<StorageMoveTable>;
