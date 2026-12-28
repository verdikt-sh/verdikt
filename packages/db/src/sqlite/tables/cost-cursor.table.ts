import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { Generated } from "kysely";

export interface CostCursorTable {
  conversation_file: string;
  cursor_json: string;
  read_at: Date;
  settled: Generated<boolean>;
}

export const COST_CURSOR_COLUMNS = {
  conversation_file: { kind: "text", nullable: false, optional: false },
  cursor_json: { kind: "text", nullable: false, optional: false },
  read_at: { kind: "timestamp", nullable: false, optional: false },
  settled: { kind: "boolean", nullable: false, optional: true },
} as const satisfies TableColumns<CostCursorTable>;
