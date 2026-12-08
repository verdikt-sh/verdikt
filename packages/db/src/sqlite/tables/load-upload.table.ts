import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface LoadUploadTable {
  organisation_id: string;
  member_id: string;
  sent_through: Date;
}

export const LOAD_UPLOAD_COLUMNS = {
  organisation_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  sent_through: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<LoadUploadTable>;
