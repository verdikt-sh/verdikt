import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SendRulesTable {
  org_id: string;
  rules_json: string;
  revision: number;
  created_at: Date;
  updated_at: Date;
}

export const SEND_RULES_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  rules_json: { kind: "text", nullable: false, optional: false },
  revision: { kind: "number", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<SendRulesTable>;
