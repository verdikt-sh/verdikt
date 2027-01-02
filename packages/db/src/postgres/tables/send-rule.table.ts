import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SendRuleTable {
  org_id: string;
  kind: string;
  rule: string;
  revision: number;
  updated_at: Date;
  updated_by: string;
}

export const SEND_RULE_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  kind: { kind: "text", nullable: false, optional: false },
  rule: { kind: "text", nullable: false, optional: false },
  revision: { kind: "number", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
  updated_by: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<SendRuleTable>;
