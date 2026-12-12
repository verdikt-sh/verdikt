import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface NotifiedStorageAlertTable {
  org_id: string;
  subject: string;
  since: Date;
}

export const NOTIFIED_STORAGE_ALERT_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  subject: { kind: "text", nullable: false, optional: false },
  since: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<NotifiedStorageAlertTable>;
