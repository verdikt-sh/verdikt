import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface AutomationOutboxTable {
  org_id: string;
  automation_id: string;
  revision: number;
}

export const AUTOMATION_OUTBOX_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  automation_id: { kind: "text", nullable: false, optional: false },
  revision: { kind: "number", nullable: false, optional: false },
} as const satisfies TableColumns<AutomationOutboxTable>;
