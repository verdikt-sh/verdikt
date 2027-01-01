import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface StorageMoveProofTable {
  move_id: string;
  files_json: string;
}

export const STORAGE_MOVE_PROOF_COLUMNS = {
  move_id: { kind: "text", nullable: false, optional: false },
  files_json: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<StorageMoveProofTable>;
