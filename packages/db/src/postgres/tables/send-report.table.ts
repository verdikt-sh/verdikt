import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SendReportTable {
  device_id: string;
  kind: string;
  member_id: string;
  sends: boolean;
  reported_at: Date;
}

export const SEND_REPORT_COLUMNS = {
  device_id: { kind: "text", nullable: false, optional: false },
  kind: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  sends: { kind: "boolean", nullable: false, optional: false },
  reported_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<SendReportTable>;
