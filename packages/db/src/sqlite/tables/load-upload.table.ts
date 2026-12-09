import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface LoadUploadTable {
  organisation_id: string;
  member_id: string;
  sent_through: Date;
  sent_subject: string | null;
  sent_subject_id: string | null;
  sent_part: string | null;
}

export const LOAD_UPLOAD_COLUMNS = {
  organisation_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  sent_through: { kind: "timestamp", nullable: false, optional: false },
  sent_subject: { kind: "text", nullable: true, optional: true },
  sent_subject_id: { kind: "text", nullable: true, optional: true },
  sent_part: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<LoadUploadTable>;
