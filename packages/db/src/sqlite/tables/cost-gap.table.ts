import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { Generated } from "kysely";

export interface CostGapTable {
  id: string;
  org_id: string;
  member_id: string;
  task_id: string;
  session_id: string;
  conversation_id: string;
  conversation_file: string | null;
  agent: string;
  agent_version: string | null;
  reason: string;
  missing: string;
  from_at: Date;
  to_at: Date;
  received: Generated<boolean>;
}

export const COST_GAP_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  conversation_id: { kind: "text", nullable: false, optional: false },
  conversation_file: { kind: "text", nullable: true, optional: true },
  agent: { kind: "text", nullable: false, optional: false },
  agent_version: { kind: "text", nullable: true, optional: true },
  reason: { kind: "text", nullable: false, optional: false },
  missing: { kind: "text", nullable: false, optional: false },
  from_at: { kind: "timestamp", nullable: false, optional: false },
  to_at: { kind: "timestamp", nullable: false, optional: false },
  received: { kind: "boolean", nullable: false, optional: true },
} as const satisfies TableColumns<CostGapTable>;
