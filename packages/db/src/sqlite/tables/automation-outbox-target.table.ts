import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface AutomationOutboxTargetTable {
  org_id: string;
}

export const AUTOMATION_OUTBOX_TARGET_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<AutomationOutboxTargetTable>;
